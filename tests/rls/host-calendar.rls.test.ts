import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { signedIn } from './helpers';
import { createListingDraft, saveListingDraft } from '@/lib/server/listings';
import { getHostCalendar, toggleCalendarSlot } from '@/lib/server/host-calendar';
import { ListingDraftInput } from '@/lib/domain/listings';

// The Host's calendar against dev (N4 part 2): tapping half hours blocks and frees them (merged
// with their neighbours), bookings and closed or past hours cannot be touched, and only the
// listing's Host can do it. Everything it creates is removed in afterAll.
const MONDAY = '2027-01-04'; // EST: local h = UTC h − 5
const at = (h: number, m = 0) => new Date(Date.UTC(2027, 0, 4, h + 5, m));
const BEFORE = new Date('2027-01-01T00:00:00Z'); // "now" for the tests: Monday is in the future
let owner: Client;
let hostId: string;
let otherId: string;
let listingId: string;
const host = () => ({ id: hostId, email: undefined });

async function manualBlocks() {
  const { rows } = await owner.query(
    `select starts_at, ends_at from public.listing_calendar_blocks where listing_id = $1 and kind = 'manual' order by starts_at`,
    [listingId],
  );
  return rows.map((r) => `${new Date(r.starts_at).toISOString()}→${new Date(r.ends_at).toISOString()}`);
}

beforeAll(async () => {
  ({ userId: hostId } = await signedIn('host1'));
  ({ userId: otherId } = await signedIn('fundador1'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
  const draft = await createListingDraft(host(), { kind: 'location', typeKey: 'loft-o-estudio', primaryLocale: 'es', title: 'Calendario del Host (RLS)' });
  if (!draft.ok) throw new Error(draft.error);
  listingId = draft.id;
  await saveListingDraft(
    host(),
    listingId,
    ListingDraftInput.parse({ primaryLocale: 'es', titleEs: 'Calendario del Host (RLS)', hourlyPrice: '100', minHours: '2', bufferMinutes: '60' }),
    { zoneKey: null, serviceZones: [], coversAllMiami: false, featureKeys: [], location: null, weeklyHours: [{ weekday: 1, startMinute: 9 * 60, durationMinutes: 8 * 60 }] },
  );
});

afterAll(async () => {
  for (const table of ['listing_calendar_blocks', 'listing_weekly_hours']) {
    await owner.query(`delete from public.${table} where listing_id = $1`, [listingId]);
  }
  await owner.query('delete from public.listings where id = $1', [listingId]);
  await owner.end();
});

describe('tocar medias horas', () => {
  it('bloquea, junta con la vecina y libera partiendo el bloqueo', async () => {
    expect(await toggleCalendarSlot(host(), listingId, at(10), BEFORE)).toEqual({ ok: true, blocked: true });
    expect(await toggleCalendarSlot(host(), listingId, at(10, 30), BEFORE)).toEqual({ ok: true, blocked: true });
    expect(await manualBlocks()).toEqual([`${at(10).toISOString()}→${at(11).toISOString()}`]);
    expect(await toggleCalendarSlot(host(), listingId, at(10), BEFORE)).toEqual({ ok: true, blocked: false });
    expect(await manualBlocks()).toEqual([`${at(10, 30).toISOString()}→${at(11).toISOString()}`]);
  });

  it('no toca reservas, horas cerradas, pasadas ni mal alineadas', async () => {
    await owner.query(
      `insert into public.listing_calendar_blocks (listing_id, kind, starts_at, ends_at, blocked_until) values ($1, 'booking', $2, $3, $4)`,
      [listingId, at(13), at(14), at(15)],
    );
    expect(await toggleCalendarSlot(host(), listingId, at(13, 30), BEFORE)).toEqual({ ok: false, error: 'booked' });
    expect(await toggleCalendarSlot(host(), listingId, at(14, 30), BEFORE)).toEqual({ ok: false, error: 'booked' }); // its buffer
    expect(await toggleCalendarSlot(host(), listingId, at(20), BEFORE)).toEqual({ ok: false, error: 'closed' });
    expect(await toggleCalendarSlot(host(), listingId, at(10), new Date('2027-02-01T00:00:00Z'))).toEqual({ ok: false, error: 'past' });
    expect(await toggleCalendarSlot(host(), listingId, at(10, 15), BEFORE)).toEqual({ ok: false, error: 'invalidSlot' });
  });

  it('solo su Host', async () => {
    expect(await toggleCalendarSlot({ id: otherId, email: undefined }, listingId, at(12), BEFORE)).toEqual({ ok: false, error: 'notFound' });
  });
});

describe('lectura del calendario', () => {
  it('el día por medias horas y las marcas del mes', async () => {
    const cal = await getHostCalendar(hostId, { day: MONDAY, only: listingId });
    expect(cal.listings.some((l) => l.id === listingId)).toBe(true);
    const states = cal.day.states[listingId]!;
    const index = (h: number, m = 0) => cal.day.slots.findIndex((s) => s.start === at(h, m).toISOString());
    expect(states[index(8)]).toBe('closed');
    expect(states[index(9)]).toBe('open');
    expect(states[index(10, 30)]).toBe('manual');
    expect(states[index(13)]).toBe('booking');
    expect(states[index(14, 30)]).toBe('booking'); // buffer
    const monday = cal.month.find((c) => c.date === MONDAY)!;
    expect(monday.bookings).toEqual([listingId]);
    expect(monday.blocked).toBe(true);
  });

  it('otro Host no ve las publicaciones ajenas', async () => {
    const cal = await getHostCalendar(otherId, { day: MONDAY, only: listingId });
    expect(cal.listings.some((l) => l.id === listingId)).toBe(false);
    expect(cal.day.states[listingId]).toBeUndefined();
  });
});
