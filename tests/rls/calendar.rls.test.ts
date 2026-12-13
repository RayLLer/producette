import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import type { SupabaseClient } from '@supabase/supabase-js';
import { anonClient, signedIn } from './helpers';
import { db } from '@/lib/server/db';
import { createListingDraft, getMyListing, saveListingDraft, type ListingDetailsInput } from '@/lib/server/listings';
import { blockBooking, listingAvailability } from '@/lib/server/calendar';
import { ListingDraftInput } from '@/lib/domain/listings';

// Hourly calendar against dev (N4): weekly hours and buffer saved with the listing form,
// availability minus blocks, and the guarantee that two bookings of a listing never overlap,
// also when they arrive at the same time. Everything it creates is removed in afterAll.
const PERMISSION_DENIED = '42501';
const MONDAY = '2027-01-04'; // EST (UTC−5): 09:00 local = 14:00Z
const at = (h: number, m = 0) => new Date(Date.UTC(2027, 0, 4, h + 5, m));
let owner: Client;
let hostClient: SupabaseClient;
let clientClient: SupabaseClient;
let hostId: string;
const created: string[] = [];
const host = () => ({ id: hostId, email: undefined });
const weekdays9to5 = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, startMinute: 9 * 60, durationMinutes: 8 * 60 }));

const details = (weeklyHours = weekdays9to5): ListingDetailsInput => ({
  zoneKey: 'wynwood',
  serviceZones: [],
  coversAllMiami: false,
  featureKeys: [],
  location: null,
  weeklyHours,
});
const form = (buffer = '60') =>
  ListingDraftInput.parse({ primaryLocale: 'es', titleEs: 'Calendario de prueba (RLS)', hourlyPrice: '100', minHours: '2', bufferMinutes: buffer });

async function listing(): Promise<string> {
  const draft = await createListingDraft(host(), { kind: 'location', typeKey: 'loft-o-estudio', primaryLocale: 'es', title: 'Calendario de prueba (RLS)' });
  if (!draft.ok) throw new Error(draft.error);
  created.push(draft.id);
  expect(await saveListingDraft(host(), draft.id, form(), details())).toEqual({ ok: true });
  return draft.id;
}

beforeAll(async () => {
  ({ client: hostClient, userId: hostId } = await signedIn('host1'));
  ({ client: clientClient } = await signedIn('cliente1'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
});

afterAll(async () => {
  if (created.length) {
    for (const table of ['listing_calendar_blocks', 'listing_weekly_hours', 'listing_locations', 'listing_feature_links']) {
      await owner.query(`delete from public.${table} where listing_id = any($1)`, [created]);
    }
    await owner.query('delete from public.listings where id = any($1)', [created]);
  }
  await owner.end();
});

describe('horario y margen en el formulario', () => {
  it('una locación nueva nace con 1 hora de margen; el horario y el margen se guardan', async () => {
    const draft = await createListingDraft(host(), { kind: 'location', typeKey: 'oficina', primaryLocale: 'es', title: 'Margen por defecto' });
    if (!draft.ok) throw new Error(draft.error);
    created.push(draft.id);
    expect((await getMyListing(hostId, draft.id))?.bufferMinutes).toBe(60);

    const id = await listing();
    const mine = await getMyListing(hostId, id);
    expect(mine?.weeklyHours).toHaveLength(5);
    expect(mine?.bufferMinutes).toBe(60);
  });

  it('un servicio nuevo nace sin margen', async () => {
    const draft = await createListingDraft(host(), { kind: 'service', typeKey: 'catering', primaryLocale: 'es', title: 'Servicio sin margen' });
    if (!draft.ok) throw new Error(draft.error);
    created.push(draft.id);
    expect((await getMyListing(hostId, draft.id))?.bufferMinutes).toBe(0);
  });

  it('un horario que se pisa no se guarda', async () => {
    const id = await listing();
    const bad = [
      { weekday: 1, startMinute: 20 * 60, durationMinutes: 6 * 60 }, // lunes 20:00 → martes 02:00
      { weekday: 2, startMinute: 60, durationMinutes: 120 },
    ];
    expect(await saveListingDraft(host(), id, form(), details(bad))).toEqual({ ok: false, error: 'hoursInvalid' });
    expect((await getMyListing(hostId, id))?.weeklyHours).toHaveLength(5); // unchanged
  });
});

describe('disponibilidad y reservas', () => {
  it('lo bloqueado no está disponible, y una reserva bloquea también su margen', async () => {
    const id = await listing();
    await owner.query(
      `insert into public.listing_calendar_blocks (listing_id, kind, starts_at, ends_at, blocked_until) values ($1, 'manual', $2, $3, $3)`,
      [id, at(11), at(12)],
    );
    let tx = await db.transaction((t) => blockBooking(t, id, { start: at(9), end: at(10) }));
    expect(tx).toMatchObject({ ok: true });
    if (tx.ok) expect(tx.blockedUntil.toISOString()).toBe(at(11).toISOString()); // 10:00 + 1 h

    const free = await listingAvailability(id, MONDAY, 1);
    expect(free.map((f) => [f.start.toISOString(), f.end.toISOString()])).toEqual([[at(12).toISOString(), at(17).toISOString()]]);

    // The buffer of the first booking (10:00–11:00) is busy too.
    tx = await db.transaction((t) => blockBooking(t, id, { start: at(10, 30), end: at(11) }));
    expect(tx).toEqual({ ok: false, error: 'notBookable' });
    // Outside the weekly hours.
    tx = await db.transaction((t) => blockBooking(t, id, { start: at(17), end: at(18) }));
    expect(tx).toEqual({ ok: false, error: 'notBookable' });
    // A booking whose buffer would run into a later block.
    await owner.query(
      `insert into public.listing_calendar_blocks (listing_id, kind, starts_at, ends_at, blocked_until) values ($1, 'manual', $2, $3, $3)`,
      [id, at(15), at(16)],
    );
    tx = await db.transaction((t) => blockBooking(t, id, { start: at(13), end: at(14, 30) }));
    expect(tx).toEqual({ ok: false, error: 'overlap' });
  });

  it('dos reservas que se pisan, pedidas a la vez, nunca existen las dos (función)', async () => {
    const id = await listing();
    const results = await Promise.all([
      db.transaction((t) => blockBooking(t, id, { start: at(12), end: at(14) })),
      db.transaction((t) => blockBooking(t, id, { start: at(13), end: at(15) })),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const { rows } = await owner.query(`select count(*)::int as n from public.listing_calendar_blocks where listing_id = $1 and kind = 'booking'`, [id]);
    expect(rows[0].n).toBe(1);
  });

  it('la base de datos rechaza dos reservas que se pisan aunque lleguen a la vez sin pasar por la función', async () => {
    const id = await listing();
    const a = new Client({ connectionString: process.env.DATABASE_URL });
    const b = new Client({ connectionString: process.env.DATABASE_URL });
    await Promise.all([a.connect(), b.connect()]);
    try {
      await Promise.all([a.query('begin'), b.query('begin')]);
      const insert = (c: Client, s: Date, e: Date) =>
        c.query(
          `insert into public.listing_calendar_blocks (listing_id, kind, starts_at, ends_at, blocked_until) values ($1, 'booking', $2, $3, $4)`,
          [id, s, e, new Date(e.getTime() + 3600_000)],
        );
      await insert(a, at(9), at(11));
      // b waits on a's row in the exclusion index; when a commits, b fails with 23P01.
      const second = insert(b, at(11, 30), at(13)).then(
        () => 'inserted',
        (err: { code?: string }) => err.code,
      );
      await a.query('commit');
      expect(await second).toBe('23P01'); // 11:30 falls inside a's buffer (11:00–12:00)
      await b.query('rollback');
    } finally {
      await Promise.all([a.end(), b.end()]);
    }
  });
});

describe('RLS', () => {
  it('los bloqueos solo los lee su Host; el horario de un borrador tampoco es público', async () => {
    const id = await listing();
    await owner.query(
      `insert into public.listing_calendar_blocks (listing_id, kind, starts_at, ends_at, blocked_until) values ($1, 'manual', $2, $3, $3)`,
      [id, at(9), at(10)],
    );
    expect((await hostClient.from('listing_calendar_blocks').select('id').eq('listing_id', id)).data).toHaveLength(1);
    expect((await clientClient.from('listing_calendar_blocks').select('id').eq('listing_id', id)).data).toEqual([]);
    expect((await anonClient().from('listing_calendar_blocks').select('id').eq('listing_id', id)).error?.code).toBe(PERMISSION_DENIED);
    expect((await anonClient().from('listing_weekly_hours').select('id').eq('listing_id', id)).data).toEqual([]);

    await owner.query(`update public.listings set status = 'published' where id = $1`, [id]);
    expect((await anonClient().from('listing_weekly_hours').select('id').eq('listing_id', id)).data).toHaveLength(5);
    const write = await hostClient.from('listing_calendar_blocks').insert({ listing_id: id, kind: 'manual', starts_at: at(9).toISOString(), ends_at: at(10).toISOString(), blocked_until: at(10).toISOString() });
    expect(write.error?.code).toBe(PERMISSION_DENIED);
  });
});
