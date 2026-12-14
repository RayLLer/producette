import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { signedIn } from './helpers';
import { LANDING_FEATURED, categorySlugFor, getCategoryPage, landingData, listSitemapCategories, searchListings } from '@/lib/server/explore';
import { DEFAULT_FILTERS, type ExploreFilters } from '@/lib/domain/explore';
import { addDays, calendarDateIn, wallClockToInstant } from '@/lib/domain/time-zone';

// Explore against dev (N5, part 2b). Every listing here has a unique word in its title (TAG), and
// every search includes it, so other listings in dev never get in the way.
const TAG = `zq${Date.now().toString(36)}`;
let owner: Client;
let hostId: string;
let previousVerifiedAt: string | null = null;
const created: string[] = [];

interface Fields {
  title: string;
  kind?: 'location' | 'service';
  status?: string;
  zone?: string | null;
  serviceZones?: string[];
  allMiami?: boolean;
  capacity?: number | null;
  hourly?: number;
  daily?: number | null;
  hours?: boolean;
  score?: number;
  /** Approximate center (map). */
  approx?: [number, number];
}

async function listing(f: Fields): Promise<string> {
  const kind = f.kind ?? 'location';
  const { rows } = await owner.query<{ id: string }>(
    `insert into public.listings (host_user_id, kind, type_key, status, primary_locale, title_es, description_es, hourly_price_cents,
       daily_price_cents, min_hours, zone_key, capacity, covers_all_miami, approx_lat, approx_lng, published_at)
     values ($1, $2, $3, $4, 'es', $5, 'Prueba de Explorar.', $6, $7, 2, $8, $9, $10, $11, $12, now() - interval '40 days') returning id`,
    [
      hostId,
      kind,
      kind === 'location' ? 'loft-o-estudio' : 'catering',
      f.status ?? 'published',
      `${f.title} ${TAG}`,
      (f.hourly ?? 100) * 100,
      f.daily ? f.daily * 100 : null,
      kind === 'location' ? (f.zone === undefined ? 'wynwood' : f.zone) : null,
      kind === 'location' ? (f.capacity === undefined ? 30 : f.capacity) : null,
      kind === 'service' ? Boolean(f.allMiami) : false,
      f.approx?.[0] ?? null,
      f.approx?.[1] ?? null,
    ],
  );
  const id = rows[0]!.id;
  created.push(id);
  for (const zone of f.serviceZones ?? []) {
    await owner.query('insert into public.listing_service_zones (listing_id, zone_key) values ($1, $2)', [id, zone]);
  }
  if (f.hours !== false) {
    for (let weekday = 1; weekday <= 7; weekday++) {
      await owner.query('insert into public.listing_weekly_hours (listing_id, weekday, start_minute, duration_minutes) values ($1, $2, 540, 480)', [id, weekday]);
    }
  }
  if (f.score !== undefined) {
    await owner.query(`insert into public.listing_rankings (listing_id, score, components) values ($1, $2, $3)`, [id, f.score, { rating: 36 }]);
  }
  return id;
}

const search = (f: Partial<ExploreFilters> = {}, locale: 'es' | 'en' = 'es') => searchListings({ ...DEFAULT_FILTERS, ...f, q: `${f.q ?? ''} ${TAG}`.trim() }, locale);
const titles = async (f: Partial<ExploreFilters> = {}) => (await search(f)).cards.map((c) => c.title.replace(` ${TAG}`, ''));

beforeAll(async () => {
  ({ userId: hostId } = await signedIn('host1'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
  previousVerifiedAt = (await owner.query('select identity_verified_at from public.accounts where id = $1', [hostId])).rows[0].identity_verified_at;
  await owner.query('update public.accounts set identity_verified_at = coalesce(identity_verified_at, now()) where id = $1', [hostId]);

  await listing({ title: 'Ático Wynwood', zone: 'wynwood', capacity: 30, hourly: 150, daily: 1000, score: 50, approx: [25.8, -80.2] });
  await listing({ title: 'Loft Brickell', zone: 'brickell', capacity: 10, hourly: 80, score: 56 });
  await listing({ title: 'Catering toda Miami', kind: 'service', allMiami: true, hourly: 60, score: 40 });
  await listing({ title: 'Seguridad Doral', kind: 'service', serviceZones: ['doral'], hourly: 90 });
  await listing({ title: 'Sin horario', hours: false });
  await listing({ title: 'Borrador', status: 'draft' });
});

afterAll(async () => {
  if (created.length) {
    for (const table of ['listing_weekly_hours', 'listing_calendar_blocks', 'listing_service_zones']) {
      await owner.query(`delete from public.${table} where listing_id = any($1)`, [created]);
    }
    await owner.query('delete from public.listings where id = any($1)', [created]); // rankings go with them
  }
  await owner.query('update public.accounts set identity_verified_at = $1 where id = $2', [previousVerifiedAt, hostId]);
  await owner.end();
});

describe('qué aparece', () => {
  it('publicadas con horario, en el orden del ranking; sin ranking, al final', async () => {
    expect(await titles()).toEqual(['Loft Brickell', 'Ático Wynwood', 'Catering toda Miami', 'Seguridad Doral']);
  });

  it('cuenta por pestaña y filtra por tipo de publicación', async () => {
    const r = await search({ kind: 'service' });
    expect(r.counts).toEqual({ all: 4, location: 2, service: 2 });
    expect(r.cards.map((c) => c.kind)).toEqual(['service', 'service']);
  });

  it('nunca devuelve el puntaje ni datos de la cuenta', async () => {
    const json = JSON.stringify(await search());
    expect(json).not.toContain('"score"');
    expect(json).not.toContain(hostId);
  });

  it('cada tarjeta lleva su URL legible', async () => {
    const card = (await search({ q: 'atico' })).cards[0]!;
    expect(card.segment).toBe(`atico-wynwood-${TAG}-${card.id}`);
  });
});

describe('filtros', () => {
  it('el texto no distingue acentos ni mayúsculas', async () => {
    expect(await titles({ q: 'ATICO' })).toEqual(['Ático Wynwood']);
    expect(await titles({ q: 'catering miami' })).toEqual(['Catering toda Miami']);
  });

  it('zona: la locación de esa zona y los servicios que la cubren (o toda Miami)', async () => {
    expect(await titles({ zone: 'wynwood' })).toEqual(['Ático Wynwood', 'Catering toda Miami']);
    expect(await titles({ zone: 'doral' })).toEqual(['Catering toda Miami', 'Seguridad Doral']);
  });

  it('capacidad: solo pide a las locaciones', async () => {
    expect(await titles({ cap: 25 })).toEqual(['Ático Wynwood', 'Catering toda Miami', 'Seguridad Doral']);
  });

  it('precio máximo por hora, o por día solo entre las que tienen precio por día', async () => {
    expect(await titles({ max: 80 })).toEqual(['Loft Brickell', 'Catering toda Miami']);
    expect(await titles({ rate: 'day' })).toEqual(['Ático Wynwood']);
    expect(await titles({ rate: 'day', max: 900 })).toEqual([]);
  });

  it('orden por precio, con el ranking como desempate', async () => {
    expect(await titles({ sort: 'price' })).toEqual(['Catering toda Miami', 'Loft Brickell', 'Seguridad Doral', 'Ático Wynwood']);
  });
});

describe('fecha', () => {
  it('sin horas libres ese día no aparece, salvo con "mostrar también los ocupados"', async () => {
    const today = calendarDateIn(new Date());
    const day = addDays(today, 5);
    const brickell = (await search({ q: 'brickell' })).cards[0]!.id;
    await owner.query(
      `insert into public.listing_calendar_blocks (listing_id, kind, starts_at, ends_at, blocked_until) values ($1, 'manual', $2, $3, $3)`,
      [brickell, wallClockToInstant(day, 540), wallClockToInstant(day, 1020)],
    );
    expect(await titles({ date: day })).toEqual(['Ático Wynwood', 'Catering toda Miami', 'Seguridad Doral']);
    const withBusy = await search({ date: day, busy: true });
    expect(withBusy.cards.map((c) => [c.title.replace(` ${TAG}`, ''), c.freeOnDate])).toEqual([
      ['Loft Brickell', false],
      ['Ático Wynwood', true],
      ['Catering toda Miami', true],
      ['Seguridad Doral', true],
    ]);
    expect((await search()).cards.every((c) => c.freeOnDate === null)).toBe(true);
  });
});

describe('mapa', () => {
  it('solo en la vista de mapa: las locaciones con su centro aproximado, en el orden de la lista', async () => {
    expect((await search()).points).toEqual([]);
    const r = await search({ view: 'map' });
    expect(r.points).toHaveLength(1); // Loft Brickell has no approximate center; services never do
    expect(r.points[0]).toMatchObject({ lat: 25.8, lng: -80.2, priceCents: 15000 });
    expect(r.points[0]!.segment).toBe(`atico-wynwood-${TAG}-${r.points[0]!.id}`);
    expect(Object.keys(r.points[0]!).sort()).toEqual(['id', 'lat', 'lng', 'priceCents', 'segment', 'title']);
  });

  it('el mapa sigue los filtros y la tarifa', async () => {
    expect((await search({ view: 'map', zone: 'brickell' })).points).toEqual([]);
    expect((await search({ view: 'map', rate: 'day' })).points[0]?.priceCents).toBe(100000);
  });
});

describe('páginas de categoría', () => {
  it('se encuentran por la URL del idioma, o por la del otro idioma para redirigir', async () => {
    const es = await getCategoryPage('lofts-y-estudios', 'es');
    expect(es).toMatchObject({ key: 'loft-o-estudio', kind: 'location', slugs: { es: 'lofts-y-estudios', en: 'lofts-and-studios' } });
    expect(es?.title).toBe('Lofts y estudios en Miami');
    const other = await getCategoryPage('lofts-and-studios', 'es');
    expect(other?.key).toBe('loft-o-estudio');
    expect((await getCategoryPage('lofts-and-studios', 'en'))?.title).toBe('Lofts and studios in Miami');
  });

  it('una URL que no es de ningún tipo activo no existe', async () => {
    expect(await getCategoryPage('no-existe', 'es')).toBeNull();
    expect(await getCategoryPage('loft-o-estudio', 'es')).toBeNull(); // the key is not a URL
    expect(await categorySlugFor('no-existe', 'en')).toBeNull();
    expect(await categorySlugFor('catering', 'en')).toBe('catering');
  });

  it('el sitemap lista las categorías que tienen publicaciones en Explorar', async () => {
    const categories = await listSitemapCategories();
    expect(categories).toContainEqual({ es: 'lofts-y-estudios', en: 'lofts-and-studios' });
    expect(categories).toContainEqual({ es: 'catering', en: 'catering' });
  });
});

describe('landing', () => {
  it('categorías con publicaciones y su número, destacados del ranking y todas las categorías activas', async () => {
    const data = await landingData('es');
    const loft = data.tiles.find((t) => t.key === 'loft-o-estudio');
    expect(loft).toMatchObject({ kind: 'location', slug: 'lofts-y-estudios', name: 'Loft o estudio' });
    expect(loft!.count).toBeGreaterThanOrEqual(2); // Ático Wynwood and Loft Brickell; "Sin horario" doesn't count
    expect(data.tiles.find((t) => t.key === 'catering')!.count).toBeGreaterThanOrEqual(2);
    expect(data.featured.length).toBeLessThanOrEqual(LANDING_FEATURED);
    expect(data.types.length).toBeGreaterThanOrEqual(17);
    const json = JSON.stringify(data);
    expect(json).not.toContain('"score"');
    expect(json).not.toContain(hostId);
  });
});
