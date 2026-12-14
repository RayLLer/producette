import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { signedIn } from './helpers';
import { getMyHostProfile, getPublicHostProfile, updateMyHostBio } from '@/lib/server/host-profile';
import { getPublicListing } from '@/lib/server/public-listings';
import { updateMyClientProfile } from '@/lib/server/profile';

// Public profile of a Host (N5 part 3) against dev. host1 ("Host Uno") gets a verified identity
// and one published listing for the run; both are restored at the end.
const TAG = `hp${Date.now().toString(36)}`;
let owner: Client;
let hostId: string;
let clientId: string;
let hostProfileId: string;
let clientProfileId: string;
let listingId: string;
let saved: { verifiedAt: string | null; hostBio: string | null; clientName: string | null; clientBio: string | null; locale: string };

beforeAll(async () => {
  ({ userId: hostId } = await signedIn('host1'));
  ({ userId: clientId } = await signedIn('cliente1'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
  const q = async (sql: string, args: unknown[]) => (await owner.query(sql, args)).rows[0];
  saved = {
    verifiedAt: (await q('select identity_verified_at from public.accounts where id = $1', [hostId])).identity_verified_at,
    hostBio: (await q(`select bio from public.profiles where user_id = $1 and segment = 'host'`, [hostId])).bio,
    clientName: (await q(`select display_name from public.profiles where user_id = $1 and segment = 'client'`, [hostId]))?.display_name ?? null,
    clientBio: (await q(`select bio from public.profiles where user_id = $1 and segment = 'client'`, [hostId]))?.bio ?? null,
    locale: (await q('select preferred_locale from public.accounts where id = $1', [hostId])).preferred_locale,
  };
  hostProfileId = (await q(`select id from public.profiles where user_id = $1 and segment = 'host'`, [hostId])).id;
  clientProfileId = (await q(`select id from public.profiles where user_id = $1 and segment = 'client'`, [clientId])).id;
  await owner.query('update public.accounts set identity_verified_at = coalesce(identity_verified_at, now()) where id = $1', [hostId]);
  listingId = (
    await q(
      `insert into public.listings (host_user_id, kind, type_key, status, primary_locale, title_es, description_es, hourly_price_cents, min_hours, zone_key, capacity, published_at)
       values ($1, 'location', 'loft-o-estudio', 'published', 'es', $2, 'Prueba del perfil.', 10000, 2, 'wynwood', 10, now()) returning id`,
      [hostId, `Loft perfil ${TAG}`],
    )
  ).id;
});

afterAll(async () => {
  await owner.query('delete from public.listings where id = $1', [listingId]);
  await owner.query('update public.accounts set identity_verified_at = $1, preferred_locale = $2 where id = $3', [saved.verifiedAt, saved.locale, hostId]);
  await owner.query(`update public.profiles set bio = $1 where user_id = $2 and segment = 'host'`, [saved.hostBio, hostId]);
  await owner.query(`update public.profiles set display_name = $1, bio = $2 where user_id = $3 and segment = 'client'`, [saved.clientName, saved.clientBio, hostId]);
  await owner.query(`update public.profiles set display_name = $1 where user_id = $2 and segment = 'host'`, [saved.clientName, hostId]);
  await owner.end();
});

describe('perfil público del Host', () => {
  it('muestra el nombre y la inicial, su historial y sus publicaciones, aunque no tengan horario', async () => {
    const p = await getPublicHostProfile(hostProfileId, 'es');
    expect(p).toMatchObject({ profileId: hostProfileId, name: 'Host U.', initials: 'HU' });
    expect(p?.history).toEqual({ completedBookings: 0, cancellations6m: 0, noShows6m: 0, reviews: { count: 0, average: null } });
    expect(p?.listings.map((c) => c.id)).toContain(listingId);
  });

  it('nunca lleva el id de la cuenta, el email ni el nombre completo', async () => {
    const json = JSON.stringify(await getPublicHostProfile(hostProfileId, 'es'));
    expect(json).not.toContain(hostId);
    expect(json).not.toContain('@');
    expect(json).not.toContain('Host Uno');
  });

  it('no existe para un perfil de cliente, un id desconocido o un Host sin identidad verificada', async () => {
    expect(await getPublicHostProfile(clientProfileId, 'es')).toBeNull();
    expect(await getPublicHostProfile('00000000-0000-4000-8000-000000000000', 'es')).toBeNull();
    expect(await getPublicHostProfile('no-es-un-id', 'es')).toBeNull();
    await owner.query('update public.accounts set identity_verified_at = null where id = $1', [hostId]);
    try {
      expect(await getPublicHostProfile(hostProfileId, 'es')).toBeNull();
    } finally {
      await owner.query('update public.accounts set identity_verified_at = now() where id = $1', [hostId]);
    }
  });

  it('la ficha enlaza al perfil con el id del perfil de Host y el nombre público', async () => {
    const listing = await getPublicListing(listingId, 'es');
    expect(listing?.host).toMatchObject({ profileId: hostProfileId, name: 'Host U.', initials: 'HU' });
  });
});

describe('mi perfil de Host', () => {
  const viewer = () => ({ id: hostId, email: undefined });

  it('el Host cambia su presentación sin tocar la de cliente', async () => {
    expect(await updateMyHostBio(viewer(), `Hola, soy Host ${TAG}`)).toBe(true);
    expect((await getMyHostProfile(viewer()))?.bio).toBe(`Hola, soy Host ${TAG}`);
    const { rows } = await owner.query(`select bio from public.profiles where user_id = $1 and segment = 'client'`, [hostId]);
    expect(rows[0].bio).toBe(saved.clientBio);
    expect((await getPublicHostProfile(hostProfileId, 'es'))?.bio).toBe(`Hola, soy Host ${TAG}`);
  });

  it('una cuenta sin Modo Host no tiene perfil de Host', async () => {
    expect(await getMyHostProfile({ id: clientId, email: undefined })).toBeNull();
    expect(await updateMyHostBio({ id: clientId, email: undefined }, 'x')).toBe(false);
  });

  it('el nombre es de la cuenta: al cambiarlo en el perfil de cliente cambia también el de Host', async () => {
    await updateMyClientProfile(viewer(), { displayName: 'Marcos López Pérez', bio: saved.clientBio, locale: 'es' });
    expect(await getMyHostProfile(viewer())).toMatchObject({ accountName: 'Marcos López Pérez', publicName: 'Marcos L.' });
    expect((await getPublicHostProfile(hostProfileId, 'es'))?.name).toBe('Marcos L.');
  });
});
