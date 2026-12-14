import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import type { SupabaseClient } from '@supabase/supabase-js';
import { anonClient, signedIn } from './helpers';
import { createListingDraft, getMyListing, saveListingDraft, type ListingDetailsInput } from '@/lib/server/listings';
import { ListingDraftInput } from '@/lib/domain/listings';
import { distanceMeters } from '@/lib/domain/approximate-area';

// Listings against dev: drafts, ownership, and the privacy rule that the exact address is read
// only by its Host (CLAUDE.md → Privacidad). Rows are committed (the browser clients must see
// them) and removed in afterAll.
const PERMISSION_DENIED = '42501';
const WYNWOOD = { lat: 25.8005, lng: -80.1994 };
let owner: Client;
let hostClient: SupabaseClient;
let otherHostClient: SupabaseClient;
let clientClient: SupabaseClient;
let hostId: string;
let otherHostId: string;
let clientId: string;
const created: string[] = [];

const draft = (extra: Record<string, string> = {}) =>
  ListingDraftInput.parse({
    primaryLocale: 'es',
    titleEs: 'Loft de prueba (RLS)',
    descriptionEs: 'Descripción de prueba.',
    hourlyPrice: '150',
    minHours: '3',
    capacity: '40',
    ...extra,
  });

const details = (extra: Partial<ListingDetailsInput> = {}): ListingDetailsInput => ({
  zoneKey: 'wynwood',
  serviceZones: [],
  coversAllMiami: false,
  featureKeys: ['wi-fi', 'luces'],
  location: { address: '250 NW 23rd St, Miami, FL', ...WYNWOOD },
  weeklyHours: [],
  ...extra,
});

async function newDraft(kind: 'location' | 'service' = 'location', typeKey = 'loft-o-estudio'): Promise<string> {
  const r = await createListingDraft({ id: hostId, email: undefined }, { kind, typeKey, primaryLocale: 'es', title: 'Loft de prueba (RLS)' });
  if (!r.ok) throw new Error(r.error);
  created.push(r.id);
  return r.id;
}

beforeAll(async () => {
  ({ client: hostClient, userId: hostId } = await signedIn('host1'));
  ({ client: otherHostClient, userId: otherHostId } = await signedIn('fundador1'));
  ({ client: clientClient, userId: clientId } = await signedIn('cliente1'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
});

afterAll(async () => {
  if (created.length) {
    for (const table of ['listing_locations', 'listing_service_zones', 'listing_feature_links', 'listing_weekly_hours', 'listing_calendar_blocks']) {
      await owner.query(`delete from public.${table} where listing_id = any($1)`, [created]);
    }
    await owner.query('delete from public.listings where id = any($1)', [created]);
  }
  await owner.end();
});

describe('crear y guardar un borrador', () => {
  it('solo un Host crea borradores, y con un tipo de su clase', async () => {
    const asClient = await createListingDraft({ id: clientId, email: undefined }, { kind: 'location', typeKey: 'loft-o-estudio', primaryLocale: 'es', title: 'x' });
    expect(asClient).toEqual({ ok: false, error: 'notHost' });
    const mismatch = await createListingDraft({ id: hostId, email: undefined }, { kind: 'location', typeKey: 'catering', primaryLocale: 'es', title: 'x' });
    expect(mismatch).toEqual({ ok: false, error: 'typeInvalid' });
  });

  it('guarda textos, precios, incluidos y el punto; el centro público queda a 160–480 m', async () => {
    const id = await newDraft();
    expect(await saveListingDraft({ id: hostId, email: undefined }, id, draft(), details())).toEqual({ ok: true });

    const mine = await getMyListing(hostId, id);
    expect(mine).toMatchObject({ status: 'draft', hourlyPriceCents: 15000, minHours: 3, capacity: 40, zoneKey: 'wynwood' });
    expect(mine?.featureKeys.sort()).toEqual(['luces', 'wi-fi']);
    expect(mine?.location).toMatchObject(WYNWOOD);

    const { rows } = await owner.query('select approx_lat, approx_lng from public.listings where id = $1', [id]);
    const d = distanceMeters(WYNWOOD, { lat: rows[0].approx_lat, lng: rows[0].approx_lng });
    expect(d).toBeGreaterThanOrEqual(159);
    expect(d).toBeLessThanOrEqual(481);
  });

  it('el centro aproximado solo cambia cuando se mueve el punto', async () => {
    const id = await newDraft();
    const viewer = { id: hostId, email: undefined };
    await saveListingDraft(viewer, id, draft(), details());
    const first = (await owner.query('select approx_lat, approx_lng from public.listings where id = $1', [id])).rows[0];
    await saveListingDraft(viewer, id, draft({ hourlyPrice: '175' }), details());
    const same = (await owner.query('select approx_lat, approx_lng from public.listings where id = $1', [id])).rows[0];
    expect(same).toEqual(first);
    await saveListingDraft(viewer, id, draft(), details({ location: { address: 'Otra dirección 123', lat: 25.761, lng: -80.192 } }));
    const moved = (await owner.query('select approx_lat, approx_lng from public.listings where id = $1', [id])).rows[0];
    expect(moved).not.toEqual(first);
  });

  it('otro Host no puede guardar la publicación ajena', async () => {
    const id = await newDraft();
    expect(await saveListingDraft({ id: otherHostId, email: undefined }, id, draft(), details())).toEqual({ ok: false, error: 'notFound' });
    expect(await getMyListing(otherHostId, id)).toBeNull();
  });

  it('rechaza puntos fuera de Miami, zonas inventadas e incluidos de otra clase', async () => {
    const id = await newDraft();
    const viewer = { id: hostId, email: undefined };
    expect(await saveListingDraft(viewer, id, draft(), details({ location: { address: 'Times Square, NY', lat: 40.758, lng: -73.985 } }))).toEqual({
      ok: false,
      error: 'locationInvalid',
    });
    expect(await saveListingDraft(viewer, id, draft(), details({ zoneKey: 'atlantida' }))).toEqual({ ok: false, error: 'zoneInvalid' });
    // "Seguro incluido" applies to services only.
    expect(await saveListingDraft(viewer, id, draft(), details({ featureKeys: ['seguro-incluido'] }))).toEqual({ ok: false, error: 'featureInvalid' });
  });

  it('un servicio guarda sus zonas o Todo Miami, sin dirección ni capacidad', async () => {
    const id = await newDraft('service', 'catering');
    const viewer = { id: hostId, email: undefined };
    const service = details({ zoneKey: null, location: null, featureKeys: ['seguro-incluido'], serviceZones: ['brickell', 'wynwood'] });
    expect(await saveListingDraft(viewer, id, draft(), service)).toEqual({ ok: true });
    let mine = await getMyListing(hostId, id);
    expect(mine).toMatchObject({ capacity: null, zoneKey: null, location: null, coversAllMiami: false });
    expect(mine?.serviceZones.sort()).toEqual(['brickell', 'wynwood']);

    await saveListingDraft(viewer, id, draft(), { ...service, coversAllMiami: true });
    mine = await getMyListing(hostId, id);
    expect(mine).toMatchObject({ coversAllMiami: true, serviceZones: [] });
  });
});

describe('RLS: quién lee qué', () => {
  let draftId: string;
  let publishedId: string;

  beforeAll(async () => {
    draftId = await newDraft();
    publishedId = await newDraft();
    await saveListingDraft({ id: hostId, email: undefined }, publishedId, draft(), details());
    await saveListingDraft({ id: hostId, email: undefined }, draftId, draft(), details());
    // Publishing arrives with the admin review (part 4); here the owner flips it directly.
    await owner.query(`update public.listings set status = 'published' where id = $1`, [publishedId]);
  });

  it('un borrador solo lo lee su Host', async () => {
    const own = await hostClient.from('listings').select('id').eq('id', draftId);
    expect(own.data).toEqual([{ id: draftId }]);
    for (const c of [anonClient(), clientClient, otherHostClient]) {
      const other = await c.from('listings').select('id').eq('id', draftId);
      expect(other.error).toBeNull();
      expect(other.data).toEqual([]);
    }
  });

  it('una publicada la lee cualquiera, con sus incluidos', async () => {
    const pub = await anonClient().from('listings').select('id, approx_lat').eq('id', publishedId);
    expect(pub.data?.[0]?.id).toBe(publishedId);
    const links = await anonClient().from('listing_feature_links').select('feature_key').eq('listing_id', publishedId);
    expect((links.data ?? []).length).toBe(2);
  });

  it('la dirección exacta solo la lee su Host, aunque esté publicada', async () => {
    const own = await hostClient.from('listing_locations').select('address, lat').eq('listing_id', publishedId);
    expect(own.data?.[0]?.lat).toBe(WYNWOOD.lat);
    for (const c of [clientClient, otherHostClient]) {
      const other = await c.from('listing_locations').select('address').eq('listing_id', publishedId);
      expect(other.error).toBeNull();
      expect(other.data).toEqual([]);
    }
    const anon = await anonClient().from('listing_locations').select('address').eq('listing_id', publishedId);
    expect(anon.error?.code).toBe(PERMISSION_DENIED);
  });

  it('el navegador no escribe publicaciones ni ubicaciones', async () => {
    const insert = await hostClient.from('listings').insert({ host_user_id: hostId, kind: 'location', type_key: 'oficina', primary_locale: 'es', title_es: 'x' });
    expect(insert.error?.code).toBe(PERMISSION_DENIED);
    const update = await hostClient.from('listings').update({ status: 'published' }).eq('id', draftId);
    expect(update.error?.code).toBe(PERMISSION_DENIED);
    const loc = await hostClient.from('listing_locations').update({ address: 'otra' }).eq('listing_id', draftId);
    expect(loc.error?.code).toBe(PERMISSION_DENIED);
  });
});
