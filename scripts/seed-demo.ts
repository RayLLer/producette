// Demo data that looks like production (scripts/demo/data.ts): 8 Hosts with verified identity and
// 22 published listings covering every catalog type, with stock photos, weekly hours, a few
// busy hours and their ranking. ONLY for producette-dev and staging; refuses anything else.
//
//   npm run seed:demo            loads it (idempotent: re-running skips what already exists)
//   npm run seed:demo -- --clean removes the demo listings and photos, and hides the demo Hosts
//
// Photos: Pixabay (Pixabay Content License: free, commercial use allowed, no attribution required),
// hand-picked ids in data.ts. Needs PIXABAY_API_KEY; downloads are cached in .demo-photos/
// (gitignored). Changing a listing's photos: --clean, then load again.
// Every photo goes through the same sharp pipeline as a Host's upload (no EXIF, WebP 400/800/1600).
//
// Env: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY, DATABASE_URL, SEED_EMAIL, SEED_PASSWORD,
// PIXABAY_API_KEY. Demo Hosts log in as SEED_EMAIL+demo-<name>@… with SEED_PASSWORD.
import { createClient } from '@supabase/supabase-js';
import { Client } from 'pg';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { DEMO_HOSTS, DEMO_LISTINGS, type DemoListing } from './demo/data';
import { LEGAL_VERSIONS } from '../lib/domain/onboarding';
import { referralCodeFrom } from '../lib/domain/referral';
import { approximateAreaCenter } from '../lib/domain/approximate-area';
import { PHOTO_WIDTHS, photoVariantPath } from '../lib/domain/photos';
import { founderNumberFor } from '../lib/domain/listings';
import { DEFAULT_PLATFORM_MEAN, hasBothLanguages, rankingScore } from '../lib/domain/ranking';
import { addDays, calendarDateIn, wallClockToInstant } from '../lib/domain/time-zone';
import { processListingPhoto } from '../lib/server/image-processing';

try {
  process.loadEnvFile('.env.local');
} catch {
  // CI passes env vars directly.
}

const ALLOWED_REFS = ['aeypdriubewywzngjzgf', 'ukbzkobdkzolftvpdqfo']; // dev, staging
const PUBLIC_BUCKET = 'listing-photos';
const CACHE_DIR = '.demo-photos';
const YEAR_SECONDS = String(60 * 60 * 24 * 365);
const DAY_MS = 24 * 60 * 60 * 1000;
const clean = process.argv.includes('--clean');

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`[seed:demo] Falta la variable ${name}`);
  return value;
}

const supabaseUrl = required('NEXT_PUBLIC_SUPABASE_URL');
const ref = new URL(supabaseUrl).hostname.split('.')[0] ?? '';
if (!ALLOWED_REFS.includes(ref)) throw new Error(`[seed:demo] Se niega a correr contra ${supabaseUrl}: solo dev o staging.`);
const databaseUrl = required('DATABASE_URL');
if (!ALLOWED_REFS.some((r) => databaseUrl.includes(r))) throw new Error('[seed:demo] DATABASE_URL no apunta a dev ni a staging.');
if (process.env.NEXT_PUBLIC_APP_ENV === 'production') throw new Error('[seed:demo] Nunca en producción.');

const supabase = createClient(supabaseUrl, required('SUPABASE_SECRET_KEY'), {
  auth: { persistSession: false, autoRefreshToken: false },
});

function alias(tag: string): string {
  const [local, domain] = required('SEED_EMAIL').split('@');
  return `${local}+${tag}@${domain}`;
}

/** Stable UUID (v4 layout) from a name, so re-runs address the same rows and files. */
function demoId(...parts: string[]): string {
  const h = createHash('sha256').update(`producette-demo:${parts.join(':')}`).digest('hex');
  const variant = ((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

const listingId = (l: DemoListing) => demoId('listing', l.slug);

async function findUser(email: string): Promise<string | null> {
  for (let page = 1; ; page++) {
    const list = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    if (list.error) throw list.error;
    const found = list.data.users.find((u) => u.email === email);
    if (found) return found.id;
    if (list.data.users.length < 200) return null;
  }
}

async function ensureUser(email: string, fullName: string): Promise<string> {
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password: required('SEED_PASSWORD'),
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (data.user) return data.user.id;
  if (error && !/already been registered|already exists/i.test(error.message)) throw error;
  const id = await findUser(email);
  if (!id) throw new Error(`[seed:demo] No se encontró el usuario "${fullName}"`);
  return id;
}

// ---------- Photos ----------

/**
 * One Pixabay photo, by id. Its API terms ask to cache requests for 24 h and to download the
 * images instead of hotlinking them: the lookup is cached for a day and the file for good, so a
 * photo already in .demo-photos/ needs no request at all.
 */
async function downloadPhoto(photoId: number): Promise<Buffer> {
  const file = `${CACHE_DIR}/${photoId}.jpg`;
  if (existsSync(file)) return readFile(file);
  const lookup = `${CACHE_DIR}/id-${photoId}.json`;
  let url: string;
  if (existsSync(lookup) && Date.now() - (await stat(lookup)).mtimeMs < DAY_MS) {
    url = JSON.parse(await readFile(lookup, 'utf8')) as string;
  } else {
    const params = new URLSearchParams({ key: required('PIXABAY_API_KEY'), id: String(photoId) });
    const res = await fetch(`https://pixabay.com/api/?${params}`);
    if (!res.ok) throw new Error(`[seed:demo] Pixabay respondió ${res.status} para la foto ${photoId}`);
    const hit = ((await res.json()) as { hits: { largeImageURL: string }[] }).hits[0];
    if (!hit) throw new Error(`[seed:demo] La foto ${photoId} ya no existe en Pixabay: cámbiala en scripts/demo/data.ts`);
    url = hit.largeImageURL; // up to 1280 px wide: the 1600 variant stays at 1280 (no enlargement)
    await writeFile(lookup, JSON.stringify(url));
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`[seed:demo] No se pudo descargar la foto ${photoId} (${res.status})`);
  const buffer = Buffer.from(await res.arrayBuffer());
  await writeFile(file, buffer);
  return buffer;
}

/** Retries network hiccups (Storage uploads over a slow connection fail now and then). */
async function withRetry<T>(what: string, fn: () => Promise<T>, tries = 4): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= tries) throw err;
      console.warn(`[seed:demo] ${what}: reintento ${attempt}/${tries - 1}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

/** Uploads the photos the listing is missing (resumes a run that stopped halfway). */
async function uploadPhotos(pg: Client, l: DemoListing, id: string): Promise<number> {
  const photos = l.photos;
  if (photos.length < 5) throw new Error(`[seed:demo] ${l.slug} necesita al menos 5 fotos`);
  const { rows } = await pg.query('select position from public.listing_photos where listing_id = $1', [id]);
  const done = new Set(rows.map((r) => r.position as number));
  const missing = photos.map((p, position) => ({ p, position })).filter(({ position }) => !done.has(position));
  // Uploads in parallel; the rows go in one by one afterwards (a pg Client runs one query at a time).
  const results = await Promise.allSettled(
    missing.map(async ({ p, position }) => {
      const processed = await processListingPhoto(await withRetry(`foto ${p}`, () => downloadPhoto(p))); // same pipeline as a Host's upload
      const photoId = demoId('photo', l.slug, String(p)); // a different stock photo gets a new URL (no stale cache)
      for (const v of processed.variants) {
        await withRetry(`subida de ${l.slug}`, async () => {
          const { error } = await supabase.storage
            .from(PUBLIC_BUCKET)
            .upload(photoVariantPath(id, photoId, v.width), v.buffer, { contentType: 'image/webp', upsert: true, cacheControl: YEAR_SECONDS });
          if (error) throw new Error(`[seed:demo] Storage: ${error.message}`);
        });
      }
      return { photoId, position, width: processed.width, height: processed.height };
    }),
  );
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    await pg.query(
      `insert into public.listing_photos (id, listing_id, position, width, height, approved) values ($1, $2, $3, $4, $5, true)
       on conflict (id) do nothing`,
      [r.value.photoId, id, r.value.position, r.value.width, r.value.height],
    );
  }
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed) throw failed.reason;
  return photos.length;
}

// ---------- Load ----------

async function load() {
  required('PIXABAY_API_KEY');
  await mkdir(CACHE_DIR, { recursive: true });

  const hostIds = new Map<string, string>();
  for (const h of DEMO_HOSTS) hostIds.set(h.tag, await ensureUser(alias(h.tag), h.name));

  const pg = new Client({ connectionString: databaseUrl });
  await pg.connect();
  try {
    // Accounts: onboarded, identity verified (a demo stand-in for Stripe Identity), Host profile
    // with bio and link code, founder number by the real rule (first approval, first 100).
    for (const h of DEMO_HOSTS) {
      const id = hostIds.get(h.tag)!;
      await pg.query('begin');
      await pg.query(`update public.accounts set identity_verified_at = coalesce(identity_verified_at, now()) where id = $1`, [id]);
      await pg.query(`update public.profiles set display_name = $1 where user_id = $2`, [h.name, id]);
      await pg.query(
        `insert into public.profiles (user_id, segment, display_name, bio, referral_code) values ($1, 'host', $2, $3, $4)
         on conflict (user_id, segment) do update set bio = excluded.bio, display_name = excluded.display_name`,
        [id, h.name, h.bioEs ?? h.bioEn, referralCodeFrom(randomBytes(16))],
      );
      for (const [document, version] of Object.entries(LEGAL_VERSIONS)) {
        await pg.query(
          `insert into public.legal_acceptances (user_id, document, version, user_agent) values ($1, $2, $3, 'seed:demo')
           on conflict (user_id, document, version) do nothing`,
          [id, document, version],
        );
      }
      await pg.query(`select pg_advisory_xact_lock(hashtext('founder_number'))`);
      const host = (await pg.query(`select founder_number from public.profiles where user_id = $1 and segment = 'host'`, [id])).rows[0];
      const all = (await pg.query(`select count(*)::int as n, max(founder_number) as highest from public.profiles where founder_number is not null`)).rows[0];
      const founderNumber = founderNumberFor({ current: host.founder_number, assigned: all.n, highest: all.highest });
      if (founderNumber !== null && host.founder_number === null) {
        await pg.query(`update public.profiles set founder_number = $1 where user_id = $2 and segment = 'host'`, [founderNumber, id]);
      }
      await pg.query('commit');
    }

    const today = calendarDateIn(new Date());
    let photos = 0;
    for (const l of DEMO_LISTINGS) {
      const id = listingId(l);
      const hostId = hostIds.get(l.host)!;
      const exists = (await pg.query('select 1 from public.listings where id = $1', [id])).rowCount;
      if (!exists) {
        await pg.query('begin');
        const loc = l.kind === 'location' ? l : null;
        const approx = loc ? approximateAreaCenter({ lat: loc.lat, lng: loc.lng }, () => randomInt(0, 2 ** 32) / 2 ** 32) : null;
        await pg.query(
          `insert into public.listings (id, host_user_id, kind, type_key, status, primary_locale, title_es, title_en, description_es,
             description_en, rules_es, rules_en, hourly_price_cents, min_hours, daily_price_cents, cleaning_fee_cents, capacity,
             has_filming_permits, requires_coi, zone_key, approx_lat, approx_lng, covers_all_miami, buffer_minutes,
             ownership_declared_at, submitted_at, published_at, created_at)
           values ($1, $2, $3, $4, 'draft', $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23,
             now() - make_interval(days => $24), now() - make_interval(days => $24), now() - make_interval(days => $24),
             now() - make_interval(days => $24 + 2))`,
          [
            id, hostId, l.kind, l.type, l.primary, l.titleEs ?? null, l.titleEn ?? null, l.descriptionEs ?? null, l.descriptionEn ?? null,
            l.rulesEs ?? null, l.rulesEn ?? null, l.hourly * 100, l.minHours, l.daily ? l.daily * 100 : null,
            loc?.cleaningFee ? loc.cleaningFee * 100 : null, loc?.capacity ?? null, loc?.permits ?? false, loc?.coi ?? false,
            loc?.zone ?? null, approx?.lat ?? null, approx?.lng ?? null, l.kind === 'service' ? l.allMiami : false,
            Math.round((loc?.bufferHours ?? 0) * 60), l.publishedDaysAgo,
          ],
        );
        if (loc) {
          await pg.query('insert into public.listing_locations (listing_id, address, lat, lng) values ($1, $2, $3, $4)', [id, loc.address, loc.lat, loc.lng]);
        } else if (l.kind === 'service') {
          for (const zone of l.zones) await pg.query('insert into public.listing_service_zones (listing_id, zone_key) values ($1, $2)', [id, zone]);
        }
        for (const feature of l.features) {
          await pg.query('insert into public.listing_feature_links (listing_id, feature_key) values ($1, $2)', [id, feature]);
        }
        for (const [from, to, startHour, endHour] of l.hours) {
          for (let weekday = from; weekday <= to; weekday++) {
            await pg.query(
              'insert into public.listing_weekly_hours (listing_id, weekday, start_minute, duration_minutes) values ($1, $2, $3, $4)',
              [id, weekday, startHour * 60, (endHour - startHour) * 60],
            );
          }
        }
        await pg.query('commit');
      }

      photos += await uploadPhotos(pg, l, id);
      // Published once it has its photos, like an approved listing.
      await pg.query(`update public.listings set status = 'published' where id = $1 and status = 'draft'`, [id]);

      // A few busy hours in the coming days, so Explore and the calendar show "Ocupado".
      const index = DEMO_LISTINGS.indexOf(l);
      if (index % 3 === 0) {
        const hasFuture = (await pg.query(`select 1 from public.listing_calendar_blocks where listing_id = $1 and starts_at > now()`, [id])).rowCount;
        if (!hasFuture) {
          for (const days of [1 + (index % 4), 4 + (index % 5)]) {
            const date = addDays(today, days);
            const start = wallClockToInstant(date, 10 * 60);
            const end = wallClockToInstant(date, 16 * 60);
            await pg.query(
              `insert into public.listing_calendar_blocks (listing_id, kind, starts_at, ends_at, blocked_until) values ($1, 'manual', $2, $3, $3)
               on conflict do nothing`,
              [id, start.toISOString(), end.toISOString()],
            );
          }
        }
      }
    }

    await rank(pg);
    console.log(`[seed:demo] Listo en ${ref}: ${DEMO_HOSTS.length} Hosts, ${DEMO_LISTINGS.length} publicaciones, ${photos} fotos.`);
  } finally {
    await pg.end();
  }
}

/**
 * Same computation as lib/server/ranking.ts (rankListings), with the pure rules of
 * lib/domain/ranking.ts. Host components are 0 until requests, bookings and reviews exist; the
 * nightly job recomputes them the same way.
 */
async function rank(pg: Client) {
  const ids = DEMO_LISTINGS.map(listingId);
  const { rows } = await pg.query(
    `select l.id, l.published_at, l.title_es, l.title_en, l.description_es, l.description_en, l.rules_es, l.rules_en, l.daily_price_cents,
       (select count(*)::int from public.listing_photos p where p.listing_id = l.id and p.approved) as photos,
       (select count(*)::int from public.listing_feature_links f where f.listing_id = l.id) as features
     from public.listings l where l.id = any($1)`,
    [ids],
  );
  const now = new Date();
  for (const r of rows) {
    const breakdown = rankingScore({
      host: { starsSum: 0, reviewCount: 0, requestsReceived: 0, requestsAnsweredOnTime: 0, completedBookings12m: 0, hostCancellations6m: 0, noShows6m: 0 },
      listing: {
        publishedAt: r.published_at ? new Date(r.published_at) : null,
        completeness: {
          approvedPhotos: r.photos,
          bothLanguages: hasBothLanguages({
            titleEs: r.title_es,
            titleEn: r.title_en,
            descriptionEs: r.description_es,
            descriptionEn: r.description_en,
          }),
          hasRules: Boolean(r.rules_es?.trim() || r.rules_en?.trim()),
          featureCount: r.features,
          hasDailyPrice: r.daily_price_cents !== null,
        },
      },
      platformMean: DEFAULT_PLATFORM_MEAN,
      now,
    });
    await pg.query(
      `insert into public.listing_rankings (listing_id, score, components, computed_at) values ($1, $2, $3, $4)
       on conflict (listing_id) do update set score = excluded.score, components = excluded.components, computed_at = excluded.computed_at`,
      [r.id, breakdown.total.toFixed(2), breakdown, now.toISOString()],
    );
  }
}

// ---------- Clean ----------

async function cleanDemo() {
  const ids = DEMO_LISTINGS.map(listingId);
  const pg = new Client({ connectionString: databaseUrl });
  await pg.connect();
  try {
    const { rows: photos } = await pg.query('select id, listing_id from public.listing_photos where listing_id = any($1)', [ids]);
    const paths = photos.flatMap((p) => PHOTO_WIDTHS.map((w) => photoVariantPath(p.listing_id, p.id, w)));
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await supabase.storage.from(PUBLIC_BUCKET).remove(paths.slice(i, i + 100));
      if (error) throw new Error(`[seed:demo] Storage: ${error.message}`);
    }
    await pg.query('begin');
    for (const table of ['listing_photos', 'listing_feature_links', 'listing_service_zones', 'listing_locations', 'listing_weekly_hours', 'listing_calendar_blocks', 'listing_revisions']) {
      await pg.query(`delete from public.${table} where listing_id = any($1)`, [ids]);
    }
    const deleted = (await pg.query('delete from public.listings where id = any($1)', [ids])).rowCount; // rankings go with them
    // The demo accounts stay (re-running reuses them) but stop being public Hosts or founders.
    const hostIds = (await Promise.all(DEMO_HOSTS.map((h) => findUser(alias(h.tag))))).filter((id): id is string => id !== null);
    await pg.query(`update public.profiles set founder_number = null where user_id = any($1)`, [hostIds]);
    await pg.query(`update public.accounts set identity_verified_at = null where id = any($1)`, [hostIds]);
    await pg.query('commit');
    console.log(`[seed:demo] Limpio en ${ref}: ${deleted} publicaciones y ${paths.length} archivos de fotos.`);
  } catch (err) {
    await pg.query('rollback').catch(() => {});
    throw err;
  } finally {
    await pg.end();
  }
}

(clean ? cleanDemo() : load()).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
