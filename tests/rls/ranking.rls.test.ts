import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { anonClient, signedIn } from './helpers';
import { rankListings, rankPublishedListings } from '@/lib/server/ranking';

// Ranking of listings against dev (N5): internal table, completeness read from the listing,
// new-listing bonus, and the nightly run over every published listing.
const PERMISSION_DENIED = '42501';
const DAY = 24 * 60 * 60 * 1000;

let owner: Client;
let hostId: string;
const created: string[] = [];

async function listing(fields: {
  status: string;
  publishedDaysAgo: number | null;
  complete: boolean;
}): Promise<string> {
  const publishedAt = fields.publishedDaysAgo === null ? null : new Date(Date.now() - fields.publishedDaysAgo * DAY);
  const { rows } = await owner.query<{ id: string }>(
    `insert into public.listings (host_user_id, kind, type_key, status, primary_locale, title_es, title_en, description_es, description_en,
       rules_es, hourly_price_cents, min_hours, daily_price_cents, published_at)
     values ($1, 'location', 'loft-o-estudio', $2, 'es', 'Ranking de prueba (RLS)', $3, 'Loft para pruebas.', $4, $5, 15000, 3, $6, $7)
     returning id`,
    [
      hostId,
      fields.status,
      fields.complete ? 'Ranking test (RLS)' : null,
      fields.complete ? 'Loft for tests.' : null,
      fields.complete ? 'Sin fiestas.' : null,
      fields.complete ? 100000 : null,
      publishedAt,
    ],
  );
  const id = rows[0]!.id;
  created.push(id);
  const photos = fields.complete ? 8 : 5;
  for (let i = 0; i < photos; i++) {
    await owner.query('insert into public.listing_photos (id, listing_id, position, width, height) values (gen_random_uuid(), $1, $2, 1600, 1200)', [id, i]);
  }
  if (fields.complete) {
    await owner.query(`insert into public.listing_feature_links (listing_id, feature_key) values ($1, 'wi-fi'), ($1, 'banos'), ($1, 'luces')`, [id]);
  }
  return id;
}

async function ranking(id: string) {
  const { rows } = await owner.query<{ score: string; components: Record<string, number>; computed_at: Date }>(
    'select score, components, computed_at from public.listing_rankings where listing_id = $1',
    [id],
  );
  return rows[0] ?? null;
}

/**
 * The score without the 24 h response component (N6): with no requests of their own, a Host gets
 * the platform rate, which depends on the requests that exist in dev. Checked on its own below.
 */
async function scoreWithoutResponse(id: string): Promise<string | undefined> {
  const r = await ranking(id);
  return r ? (Number(r.score) - r.components.response!).toFixed(2) : undefined;
}

beforeAll(async () => {
  ({ userId: hostId } = await signedIn('host1'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
});

afterAll(async () => {
  if (created.length) {
    for (const table of ['listing_photos', 'listing_feature_links']) {
      await owner.query(`delete from public.${table} where listing_id = any($1)`, [created]);
    }
    await owner.query('delete from public.listings where id = any($1)', [created]); // rankings go with them
  }
  await owner.end();
});

describe('listing_rankings: tabla interna', () => {
  it('ni anon ni un usuario con sesión la leen ni la escriben', async () => {
    const { client } = await signedIn('host1');
    expect((await anonClient().from('listing_rankings').select('score')).error?.code).toBe(PERMISSION_DENIED);
    expect((await client.from('listing_rankings').select('score')).error?.code).toBe(PERMISSION_DENIED);
    const write = await client.from('listing_rankings').insert({ listing_id: created[0] ?? '00000000-0000-0000-0000-000000000000', score: 100, components: {} });
    expect(write.error?.code).toBe(PERMISSION_DENIED);
  });
});

describe('cálculo', () => {
  it('publicación completa y nueva: 36 de calificación base + 10 completa + 10 de bono', async () => {
    const id = await listing({ status: 'published', publishedDaysAgo: 1, complete: true });
    expect(await rankListings([id])).toBe(1);
    const r = await ranking(id);
    expect(await scoreWithoutResponse(id)).toBe('56.00');
    expect(r?.components).toMatchObject({ rating: 36, completeness: 10, newBonus: 10, bookings: 0 });
    // No requests of their own: 20 × the platform rate (1 while dev has none).
    expect(r?.components.response).toBeGreaterThanOrEqual(0);
    expect(r?.components.response).toBeLessThanOrEqual(20);
  });

  it('solo lo mínimo y con más de 30 días: solo la calificación base', async () => {
    const id = await listing({ status: 'published', publishedDaysAgo: 45, complete: false });
    await rankListings([id]);
    expect(await scoreWithoutResponse(id)).toBe('36.00');
  });

  it('las fotos sin aprobar no cuentan para "completa"', async () => {
    const id = await listing({ status: 'published', publishedDaysAgo: 45, complete: true });
    await owner.query('update public.listing_photos set approved = false where listing_id = $1 and position >= 6', [id]);
    await rankListings([id]);
    expect((await ranking(id))?.components).toMatchObject({ completeness: 8 });
  });

  it('volver a calcular reemplaza la fila', async () => {
    const id = await listing({ status: 'published', publishedDaysAgo: 45, complete: false });
    await rankListings([id]);
    await owner.query(`update public.listings set rules_es = 'Sin fiestas.' where id = $1`, [id]);
    await rankListings([id]);
    const { rows } = await owner.query('select count(*)::int as n from public.listing_rankings where listing_id = $1', [id]);
    expect(rows[0].n).toBe(1);
    expect(await scoreWithoutResponse(id)).toBe('38.00');
  });
});

describe('proceso nocturno', () => {
  it('calcula las publicadas sin ranking o con ranking viejo, no las demás, y repetirlo no cambia nada', async () => {
    const fresh = await listing({ status: 'published', publishedDaysAgo: 2, complete: false });
    const stale = await listing({ status: 'published', publishedDaysAgo: 60, complete: false });
    const draft = await listing({ status: 'draft', publishedDaysAgo: null, complete: true });
    await owner.query(
      `insert into public.listing_rankings (listing_id, score, components, computed_at) values ($1, 99, '{}', now() - interval '2 days')`,
      [stale],
    );

    const now = new Date();
    expect(await rankPublishedListings(now)).toBeGreaterThanOrEqual(2);
    expect(await scoreWithoutResponse(fresh)).toBe('46.00');
    expect(await scoreWithoutResponse(stale)).toBe('36.00');
    expect((await ranking(stale))?.computed_at.getTime()).toBe(now.getTime());
    expect(await ranking(draft)).toBeNull();

    expect(await rankPublishedListings(now)).toBe(0);
  });
});
