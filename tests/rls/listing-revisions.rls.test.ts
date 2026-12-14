import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { sql } from 'drizzle-orm';
import type { SupabaseClient } from '@supabase/supabase-js';
import { anonClient, signedIn } from './helpers';
import { db, type Tx } from '@/lib/server/db';
import { createListingDraft, saveListingDraft, type ListingDetailsInput } from '@/lib/server/listings';
import { approveRevision, discardRevision, getRevisionView, rejectRevision, submitRevision } from '@/lib/server/listing-revisions';
import { deleteListingPhoto } from '@/lib/server/photos';
import { ListingDraftInput } from '@/lib/domain/listings';
import type { PanelViewer } from '@/lib/server/auth';

// Editing published listings against dev (N3, part 4b): minor changes go live at once, reviewed
// ones wait in the revision while the approved version stays visible; new photos wait too.
// Decisions of the panel run in rolled-back transactions (audit_log is insert-only).
const PERMISSION_DENIED = '42501';
class Rollback extends Error {}
async function rolledBack<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  let result: T | undefined;
  await db
    .transaction(async (tx) => {
      result = await fn(tx);
      throw new Rollback();
    })
    .catch((err) => {
      if (!(err instanceof Rollback)) throw err;
    });
  return result as T;
}

let owner: Client;
let hostClient: SupabaseClient;
let clientClient: SupabaseClient;
let hostId: string;
let reviewer: PanelViewer;
const created: string[] = [];
const host = () => ({ id: hostId, email: undefined });
const WYNWOOD = { address: '250 NW 23rd St, Miami', lat: 25.8005, lng: -80.1994 };

const form = (extra: Record<string, string> = {}) =>
  ListingDraftInput.parse({
    primaryLocale: 'es',
    titleEs: 'Publicada de prueba (RLS)',
    descriptionEs: 'Descripción aprobada.',
    hourlyPrice: '150',
    minHours: '3',
    capacity: '20',
    ...extra,
  });
const details = (extra: Partial<ListingDetailsInput> = {}): ListingDetailsInput => ({
  zoneKey: 'wynwood',
  serviceZones: [],
  coversAllMiami: false,
  featureKeys: [],
  location: WYNWOOD,
  weeklyHours: [],
  ...extra,
});

/** A published location with 5 approved photos. */
async function published(): Promise<string> {
  const draft = await createListingDraft(host(), { kind: 'location', typeKey: 'loft-o-estudio', primaryLocale: 'es', title: 'Publicada de prueba (RLS)' });
  if (!draft.ok) throw new Error(draft.error);
  created.push(draft.id);
  await saveListingDraft(host(), draft.id, form(), details());
  for (let i = 0; i < 5; i++) {
    await owner.query('insert into public.listing_photos (id, listing_id, position, width, height) values (gen_random_uuid(), $1, $2, 10, 10)', [draft.id, i]);
  }
  await owner.query(`update public.listings set status = 'published', published_at = now() where id = $1`, [draft.id]);
  return draft.id;
}

const listing = async (id: string) =>
  (await owner.query('select title_es, hourly_price_cents, approx_lat, zone_key from public.listings where id = $1', [id])).rows[0];

beforeAll(async () => {
  ({ client: hostClient, userId: hostId } = await signedIn('host1'));
  ({ client: clientClient } = await signedIn('cliente1'));
  const { userId: soporteId } = await signedIn('soporte1');
  reviewer = { id: soporteId, email: undefined, role: 'soporte' };
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
});

afterAll(async () => {
  if (created.length) {
    for (const table of ['listing_revisions', 'listing_photos', 'listing_locations', 'listing_service_zones', 'listing_feature_links', 'listing_weekly_hours', 'listing_calendar_blocks']) {
      await owner.query(`delete from public.${table} where listing_id = any($1)`, [created]);
    }
    await owner.query('delete from public.listings where id = any($1)', [created]);
  }
  await owner.end();
});

describe('editar una publicada', () => {
  it('el precio se publica al momento y no abre revisión', async () => {
    const id = await published();
    expect(await saveListingDraft(host(), id, form({ hourlyPrice: '175' }), details())).toEqual({ ok: true, pendingReview: false });
    expect((await listing(id)).hourly_price_cents).toBe(17500);
    expect(await getRevisionView(id)).toBeNull();
  });

  it('el título y la dirección esperan revisión; se sigue viendo la versión aprobada', async () => {
    const id = await published();
    const before = await listing(id);
    const result = await saveListingDraft(
      host(),
      id,
      form({ titleEs: 'Título nuevo', hourlyPrice: '160' }),
      details({ location: { address: 'Otra dirección 123, Miami', lat: 25.761, lng: -80.192 }, zoneKey: 'downtown' }),
    );
    expect(result).toEqual({ ok: true, pendingReview: true });
    const now = await listing(id);
    expect(now.title_es).toBe(before.title_es); // still the approved one
    expect(now.zone_key).toBe('wynwood');
    expect(now.approx_lat).toBe(before.approx_lat);
    expect(now.hourly_price_cents).toBe(16000); // minor field: live
    const view = await getRevisionView(id);
    expect(view).toMatchObject({ status: 'draft', changed: ['texts', 'location'] });
    expect(view?.fields.titleEs).toBe('Título nuevo');
    const loc = await owner.query('select address from public.listing_locations where listing_id = $1', [id]);
    expect(loc.rows[0].address).toBe(WYNWOOD.address); // exact address not touched yet
  });

  it('enviada a revisión, sus campos no cambian, y si se intenta no se guarda nada', async () => {
    const id = await published();
    await saveListingDraft(host(), id, form({ titleEs: 'Título nuevo' }), details());
    expect(await submitRevision(host(), id)).toEqual({ ok: true });
    expect(await submitRevision(host(), id)).toEqual({ ok: false, error: 'wrongStatus' });
    expect(await saveListingDraft(host(), id, form({ titleEs: 'Otro título', hourlyPrice: '999' }), details())).toEqual({
      ok: false,
      error: 'revisionInReview',
    });
    expect((await listing(id)).hourly_price_cents).toBe(15000); // refused before writing
    // Minor fields still save while the revision waits, if the reviewed ones are left as sent.
    expect(await saveListingDraft(host(), id, form({ titleEs: 'Título nuevo', hourlyPrice: '180' }), details())).toEqual({
      ok: true,
      pendingReview: true,
    });
    expect((await listing(id)).hourly_price_cents).toBe(18000);
  });

  it('volver a los valores aprobados cierra la revisión sola', async () => {
    const id = await published();
    await saveListingDraft(host(), id, form({ titleEs: 'Título nuevo' }), details());
    expect(await saveListingDraft(host(), id, form(), details())).toEqual({ ok: true, pendingReview: false });
    expect(await getRevisionView(id)).toBeNull();
  });
});

describe('decisión del panel sobre los cambios (se deshace al terminar)', () => {
  let id: string;
  let revisionId: string;
  beforeAll(async () => {
    id = await published();
    await saveListingDraft(host(), id, form({ titleEs: 'Título aprobado nuevo' }), details({ zoneKey: 'midtown', location: { address: 'Midtown 100, Miami', lat: 25.81, lng: -80.193 } }));
    await owner.query('insert into public.listing_photos (id, listing_id, position, width, height, approved) values (gen_random_uuid(), $1, 5, 10, 10, false)', [id]);
    await submitRevision(host(), id);
    revisionId = (await getRevisionView(id))!.id;
  });

  it('aprobar aplica título, zona, dirección, centro y fotos nuevas, con bitácora y aviso', async () => {
    const out = await rolledBack(async (tx) => {
      const result = await approveRevision(reviewer, revisionId, 'Cambios correctos', tx);
      const { rows: l } = await tx.execute<{ title_es: string; zone_key: string; approx_lat: number }>(
        sql`select title_es, zone_key, approx_lat from public.listings where id = ${id}`,
      );
      const { rows: loc } = await tx.execute<{ address: string }>(sql`select address from public.listing_locations where listing_id = ${id}`);
      const { rows: pend } = await tx.execute<{ n: number }>(sql`select count(*)::int as n from public.listing_photos where listing_id = ${id} and not approved`);
      const { rows: audit } = await tx.execute<{ action: string }>(sql`select action from public.audit_log where entity_id = ${id} order by id desc limit 1`);
      const { rows: note } = await tx.execute<{ kind: string }>(
        sql`select kind from public.notifications where user_id = ${hostId} order by created_at desc limit 1`,
      );
      return { result, l: l[0], loc: loc[0], pending: pend[0]!.n, audit: audit[0], note: note[0] };
    });
    expect(out.result).toEqual({ ok: true });
    expect(out.l).toMatchObject({ title_es: 'Título aprobado nuevo', zone_key: 'midtown' });
    expect(out.loc?.address).toBe('Midtown 100, Miami');
    expect(out.pending).toBe(0);
    expect(out.audit?.action).toBe('listing.changes.approve');
    expect(out.note?.kind).toBe('listing-changes-approved');
    expect((await listing(id)).title_es).toBe('Publicada de prueba (RLS)'); // rolled back
  });

  it('rechazar devuelve los cambios al Host con el motivo, sin perder nada', async () => {
    const out = await rolledBack(async (tx) => {
      const result = await rejectRevision(reviewer, revisionId, 'La dirección no coincide', tx);
      const { rows } = await tx.execute<{ status: string; rejection_reason: string; title_es: string }>(
        sql`select status, rejection_reason, title_es from public.listing_revisions where id = ${revisionId}`,
      );
      return { result, rev: rows[0] };
    });
    expect(out.result).toEqual({ ok: true });
    expect(out.rev).toEqual({ status: 'draft', rejection_reason: 'La dirección no coincide', title_es: 'Título aprobado nuevo' });
  });
});

describe('fotos de una publicada', () => {
  it('no se puede bajar de 5 fotos visibles; una nueva pendiente sí se quita', async () => {
    const id = await published();
    const { rows } = await owner.query('select id from public.listing_photos where listing_id = $1 order by position', [id]);
    expect(await deleteListingPhoto(host(), id, rows[0].id)).toEqual({ ok: false, error: 'tooFewPhotos' });
    const pending = await owner.query(
      'insert into public.listing_photos (id, listing_id, position, width, height, approved) values (gen_random_uuid(), $1, 5, 10, 10, false) returning id',
      [id],
    );
    expect(await deleteListingPhoto(host(), id, pending.rows[0].id)).toEqual({ ok: true });
  });

  it('descartar los cambios borra las fotos nuevas y deja la versión aprobada', async () => {
    const id = await published();
    await saveListingDraft(host(), id, form({ titleEs: 'Se descarta' }), details());
    await owner.query('insert into public.listing_photos (id, listing_id, position, width, height, approved) values (gen_random_uuid(), $1, 5, 10, 10, false)', [id]);
    expect(await discardRevision(host(), id)).toEqual({ ok: true });
    expect(await getRevisionView(id)).toBeNull();
    const { rows } = await owner.query('select count(*)::int as n from public.listing_photos where listing_id = $1 and not approved', [id]);
    expect(rows[0].n).toBe(0);
  });
});

describe('RLS', () => {
  it('el cambio pendiente (con la dirección nueva) solo lo lee su Host; las fotos pendientes no se ven en público', async () => {
    const id = await published();
    await saveListingDraft(host(), id, form({ titleEs: 'Privado' }), details({ location: { address: 'Secreta 1, Miami', lat: 25.78, lng: -80.2 } }));
    await owner.query('insert into public.listing_photos (id, listing_id, position, width, height, approved) values (gen_random_uuid(), $1, 5, 10, 10, false)', [id]);

    const own = await hostClient.from('listing_revisions').select('address').eq('listing_id', id);
    expect(own.data?.[0]?.address).toBe('Secreta 1, Miami');
    const other = await clientClient.from('listing_revisions').select('address').eq('listing_id', id);
    expect(other.data).toEqual([]);
    const anon = await anonClient().from('listing_revisions').select('address').eq('listing_id', id);
    expect(anon.error?.code).toBe(PERMISSION_DENIED);

    const publicPhotos = await anonClient().from('listing_photos').select('approved').eq('listing_id', id);
    expect((publicPhotos.data ?? []).every((p) => p.approved)).toBe(true);
    expect(publicPhotos.data).toHaveLength(5);
    const hostPhotos = await hostClient.from('listing_photos').select('approved').eq('listing_id', id);
    expect(hostPhotos.data).toHaveLength(6);

    const write = await hostClient.from('listing_revisions').update({ title_es: 'x' }).eq('listing_id', id);
    expect(write.error?.code).toBe(PERMISSION_DENIED);
  });
});
