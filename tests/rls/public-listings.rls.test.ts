import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { signedIn } from './helpers';
import { getPublicListing, getPublicMonth, listSitemapListings } from '@/lib/server/public-listings';
import { addDays, calendarDateIn, wallClockToInstant } from '@/lib/domain/time-zone';

// Public listing page against dev (N5, part 2a): only published listings of verified Hosts, only
// approved photos, never the exact address; free hours from the weekly schedule minus blocks.
let owner: Client;
let hostId: string;
let previousVerifiedAt: string | null = null;
const created: string[] = [];
const EXACT_ADDRESS = '1234 Secret Test Ave, Miami';

async function listing(fields: { status?: string; bilingual?: boolean; hours?: boolean } = {}): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `insert into public.listings (host_user_id, kind, type_key, status, primary_locale, title_es, title_en, description_es, description_en,
       rules_es, hourly_price_cents, min_hours, zone_key, approx_lat, approx_lng, published_at)
     values ($1, 'location', 'loft-o-estudio', $2, 'es', 'Ficha de prueba (RLS)', $3, 'Loft para pruebas.', $4, 'Sin fiestas.', 15000, 3,
       'wynwood', 25.80, -80.20, now())
     returning id`,
    [hostId, fields.status ?? 'published', fields.bilingual ? 'Test listing (RLS)' : null, fields.bilingual ? 'Loft for tests.' : null],
  );
  const id = rows[0]!.id;
  created.push(id);
  await owner.query('insert into public.listing_locations (listing_id, address, lat, lng) values ($1, $2, 25.8005, -80.1994)', [id, EXACT_ADDRESS]);
  for (let i = 0; i < 6; i++) {
    await owner.query('insert into public.listing_photos (id, listing_id, position, width, height, approved) values (gen_random_uuid(), $1, $2, 1600, 1200, $3)', [
      id,
      i,
      i < 5,
    ]);
  }
  if (fields.hours !== false) {
    // Every day from 09:00 for 8 hours.
    for (let weekday = 1; weekday <= 7; weekday++) {
      await owner.query('insert into public.listing_weekly_hours (listing_id, weekday, start_minute, duration_minutes) values ($1, $2, 540, 480)', [id, weekday]);
    }
  }
  return id;
}

beforeAll(async () => {
  ({ userId: hostId } = await signedIn('host1'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
  previousVerifiedAt = (await owner.query('select identity_verified_at from public.accounts where id = $1', [hostId])).rows[0].identity_verified_at;
  await owner.query('update public.accounts set identity_verified_at = coalesce(identity_verified_at, now()) where id = $1', [hostId]);
});

afterAll(async () => {
  if (created.length) {
    for (const table of ['listing_photos', 'listing_locations', 'listing_weekly_hours', 'listing_calendar_blocks']) {
      await owner.query(`delete from public.${table} where listing_id = any($1)`, [created]);
    }
    await owner.query('delete from public.listings where id = any($1)', [created]);
  }
  await owner.query('update public.accounts set identity_verified_at = $1 where id = $2', [previousVerifiedAt, hostId]);
  await owner.end();
});

describe('ficha pública', () => {
  it('muestra una publicada con solo las fotos aprobadas y sin la dirección exacta', async () => {
    const id = await listing();
    const l = await getPublicListing(id, 'es');
    expect(l).toMatchObject({ id, title: 'Ficha de prueba (RLS)', textLocale: 'es', zoneName: 'Wynwood', hasWeeklyHours: true, rules: 'Sin fiestas.' });
    expect(l?.photos).toHaveLength(5);
    expect(l?.approxCenter).toEqual({ lat: 25.8, lng: -80.2 });
    const json = JSON.stringify(l);
    expect(json).not.toContain('Secret Test');
    expect(json).not.toContain('25.8005');
    expect(json).not.toContain(hostId); // no account ids either
  });

  it('en inglés usa los textos en inglés si el Host los escribió; si no, los originales', async () => {
    const bilingual = await listing({ bilingual: true });
    expect(await getPublicListing(bilingual, 'en')).toMatchObject({ textLocale: 'en', title: 'Test listing (RLS)', rules: 'Sin fiestas.' });
    const onlyEs = await listing();
    expect(await getPublicListing(onlyEs, 'en')).toMatchObject({ textLocale: 'es', title: 'Ficha de prueba (RLS)' });
  });

  it('no muestra borradores, pausadas ni publicaciones de un Host sin identidad verificada', async () => {
    expect(await getPublicListing(await listing({ status: 'draft' }), 'es')).toBeNull();
    expect(await getPublicListing(await listing({ status: 'paused' }), 'es')).toBeNull();
    const id = await listing();
    await owner.query('update public.accounts set identity_verified_at = null where id = $1', [hostId]);
    try {
      expect(await getPublicListing(id, 'es')).toBeNull();
    } finally {
      await owner.query('update public.accounts set identity_verified_at = now() where id = $1', [hostId]);
    }
    expect(await getPublicListing('no-es-un-uuid', 'es')).toBeNull();
  });
});

describe('horas libres', () => {
  it('los días con horario tienen horas libres; un bloqueo que deja menos del mínimo quita el día', async () => {
    const id = await listing();
    const today = calendarDateIn(new Date());
    // A day in the next month, so "now" never cuts it.
    const day = addDays(`${addDays(`${today.slice(0, 7)}-28`, 7).slice(0, 7)}-01`, 9);
    const before = await getPublicMonth({ id, minHours: 3 }, day);
    expect(before.freeDays).toContain(day);
    expect(before.ranges).toEqual([{ start: wallClockToInstant(day, 540), end: wallClockToInstant(day, 1020) }]);

    // Blocked 11:00–16:00: 09:00–11:00 and 16:00–17:00 remain, both shorter than 3 hours.
    await owner.query(
      `insert into public.listing_calendar_blocks (listing_id, kind, starts_at, ends_at, blocked_until) values ($1, 'manual', $2, $3, $3)`,
      [id, wallClockToInstant(day, 660), wallClockToInstant(day, 960)],
    );
    const after = await getPublicMonth({ id, minHours: 3 }, day);
    expect(after.freeDays).not.toContain(day);
    expect(after.ranges).toEqual([]);
    expect(after.freeDays).toContain(addDays(day, 1));
  });
});

describe('sitemap', () => {
  it('incluye las públicas con horario y no las que no tienen horario ni los borradores', async () => {
    const withHours = await listing();
    const withoutHours = await listing({ hours: false });
    const draft = await listing({ status: 'draft' });
    const ids = (await listSitemapListings()).map((l) => l.id);
    expect(ids).toContain(withHours);
    expect(ids).not.toContain(withoutHours);
    expect(ids).not.toContain(draft);
  });
});
