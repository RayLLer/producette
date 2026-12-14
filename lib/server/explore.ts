import 'server-only';
import { and, asc, eq, gte, inArray, isNotNull, lt, gt, lte, or, sql, type SQL } from 'drizzle-orm';
import { db } from '@/lib/server/db';
import {
  accounts,
  listingCalendarBlocks,
  listingPhotos,
  listingRankings,
  listingServiceZones,
  listingTypes,
  listingWeeklyHours,
  listingZones,
  listings,
  profiles,
} from '@/lib/server/db/generated/schema';
import { publicListingCondition, publicSegments, type PublicPhoto } from '@/lib/server/public-listings';
import { publicStorageUrl } from '@/lib/server/supabase-admin';
import { PHOTO_WIDTHS, photoVariantPath } from '@/lib/domain/photos';
import { freeIntervals, openWindows, type Interval, type WeeklyRange } from '@/lib/domain/availability';
import { bookableRanges, listingTextLocale, localizedText, minBookingMinutes, rangesStartingOn, type Locale } from '@/lib/domain/public-listing';
import { DEFAULT_FILTERS, EXPLORE_PAGE_SIZE, sortExplore, type ExploreFilters, type ExploreKind } from '@/lib/domain/explore';
import { categoryTiles } from '@/lib/domain/landing';
import { addDays, startOfDayIn } from '@/lib/domain/time-zone';

// Explore (N5; docs/explorar.md → Explorar). Public data, no session: the same visibility as the
// public listing page (publicListingCondition) plus weekly hours (decision of 2026-12-14). The
// ranking score orders on the server and never reaches the browser.
//
// Phase 1 is one city: the filters run in SQL, then availability, order and page in TS over the
// matching set (a few hundred listings). Past a few thousand, move the order and page to SQL.

export interface ExploreCard {
  id: string;
  /** Readable URL segment in the visitor's language. */
  segment: string;
  kind: 'location' | 'service';
  typeName: string;
  title: string;
  textLocale: Locale;
  /** Locations: their zone. Services: 'all' (all of Miami) or the zones they cover. */
  area: { zone: string | null } | { all: true } | { zones: string[] };
  capacity: number | null;
  /** Price for the chosen rate, in cents. */
  priceCents: number | null;
  minHours: number | null;
  founder: boolean;
  cover: PublicPhoto | null;
  /** With a date: whether a booking of the minimum length can start that day. */
  freeOnDate: boolean | null;
}

/** A location on the Explore map: approximate center only (never the exact point). */
export interface ExploreMapPoint {
  id: string;
  segment: string;
  title: string;
  lat: number;
  lng: number;
  priceCents: number | null;
}

export interface ExploreResult {
  cards: ExploreCard[];
  total: number;
  page: number;
  pages: number;
  counts: Record<ExploreKind, number>;
  /** Map view: every matching location (not only this page), in result order. */
  points: ExploreMapPoint[];
}

/** Lowercase without accents, in SQL and in TS alike, so "atico" finds "Ático". */
const ACCENTED = 'áàäâãéèëêíìïîóòöôõúùüûñç';
const PLAIN = 'aaaaaeeeeiiiiooooouuuunc';
const folded = (expr: SQL) => sql`translate(lower(${expr}), ${ACCENTED}, ${PLAIN})`;
function foldText(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

function searchCondition(q: string): SQL | undefined {
  const words = foldText(q).split(/\s+/).filter(Boolean).slice(0, 6);
  if (words.length === 0) return undefined;
  const haystack = folded(
    sql`concat_ws(' ', ${listings.titleEs}, ${listings.titleEn}, ${listings.descriptionEs}, ${listings.descriptionEn}, ${listingTypes.nameEs}, ${listingTypes.nameEn})`,
  );
  return and(...words.map((w) => sql`${haystack} like ${`%${likeEscape(w)}%`}`));
}

/** A location in the zone, or a service that covers it (or all of Miami). */
function zoneCondition(zone: string): SQL {
  return or(
    and(eq(listings.kind, 'location'), eq(listings.zoneKey, zone)),
    and(
      eq(listings.kind, 'service'),
      or(
        eq(listings.coversAllMiami, true),
        sql`exists (select 1 from ${listingServiceZones} z where z.listing_id = "listings"."id" and z.zone_key = ${zone})`,
      ),
    ),
  )!;
}

/**
 * `hostUserId` (server only, never from the URL) limits the search to one Host for their public
 * profile, which lists every published listing, with or without weekly hours.
 */
export async function searchListings(
  f: ExploreFilters,
  locale: Locale,
  now = new Date(),
  opts: { hostUserId?: string } = {},
): Promise<ExploreResult> {
  const priceColumn = f.rate === 'day' ? listings.dailyPriceCents : listings.hourlyPriceCents;
  const conditions: (SQL | undefined)[] = [
    publicListingCondition(),
    opts.hostUserId
      ? eq(listings.hostUserId, opts.hostUserId)
      : sql`exists (select 1 from ${listingWeeklyHours} w where w.listing_id = "listings"."id")`,
    searchCondition(f.q),
    f.type ? eq(listings.typeKey, f.type) : undefined,
    f.zone ? zoneCondition(f.zone) : undefined,
    // Capacity only applies to locations; services stay in the results.
    f.cap !== null ? or(eq(listings.kind, 'service'), gte(listings.capacity, f.cap)) : undefined,
    // Per day: only listings with a daily price.
    f.rate === 'day' ? isNotNull(listings.dailyPriceCents) : undefined,
    f.max !== null ? lte(priceColumn, f.max * 100) : undefined,
  ];

  const rows = await db
    .select({
      id: listings.id,
      kind: listings.kind,
      primaryLocale: listings.primaryLocale,
      titleEs: listings.titleEs,
      titleEn: listings.titleEn,
      descriptionEs: listings.descriptionEs,
      descriptionEn: listings.descriptionEn,
      typeNameEs: listingTypes.nameEs,
      typeNameEn: listingTypes.nameEn,
      zoneNameEs: listingZones.nameEs,
      zoneNameEn: listingZones.nameEn,
      coversAllMiami: listings.coversAllMiami,
      capacity: listings.capacity,
      priceCents: priceColumn,
      minHours: listings.minHours,
      founderNumber: profiles.founderNumber,
      publishedAt: listings.publishedAt,
      approxLat: listings.approxLat,
      approxLng: listings.approxLng,
      score: listingRankings.score,
      ratingPoints: sql<number | null>`(${listingRankings.components}->>'rating')::numeric`,
    })
    .from(listings)
    .innerJoin(accounts, eq(accounts.id, listings.hostUserId))
    .innerJoin(listingTypes, eq(listingTypes.key, listings.typeKey))
    .leftJoin(listingZones, eq(listingZones.key, listings.zoneKey))
    .leftJoin(profiles, and(eq(profiles.userId, listings.hostUserId), eq(profiles.segment, 'host')))
    .leftJoin(listingRankings, eq(listingRankings.listingId, listings.id))
    .where(and(...conditions.filter((c): c is SQL => c !== undefined)));

  const free = f.date ? await freeOnDate(rows, f.date, now) : null;
  const visible = free && !f.busy ? rows.filter((r) => free.get(r.id)) : rows;
  const counts: Record<ExploreKind, number> = {
    all: visible.length,
    location: visible.filter((r) => r.kind === 'location').length,
    service: visible.filter((r) => r.kind === 'service').length,
  };
  const inKind = f.kind === 'all' ? visible : visible.filter((r) => r.kind === f.kind);
  const sorted = sortExplore(
    inKind.map((r) => ({
      ...r,
      score: r.score === null ? null : Number(r.score),
      ratingPoints: r.ratingPoints === null ? 0 : Number(r.ratingPoints),
      publishedAt: r.publishedAt ? new Date(r.publishedAt) : null,
    })),
    f.sort,
  );

  const pages = Math.max(1, Math.ceil(sorted.length / EXPLORE_PAGE_SIZE));
  const page = Math.min(f.page, pages);
  const slice = sorted.slice((page - 1) * EXPLORE_PAGE_SIZE, page * EXPLORE_PAGE_SIZE);
  const ids = slice.map((r) => r.id);
  const [covers, serviceZones] = await Promise.all([coversFor(ids), serviceZonesFor(slice.filter((r) => r.kind === 'service').map((r) => r.id), locale)]);

  const name = (es: string, en: string) => (locale === 'en' ? en : es);
  const cards = slice.map((r): ExploreCard => {
    const primaryLocale = r.primaryLocale as Locale;
    const textLocale = listingTextLocale({ ...r, primaryLocale }, locale);
    const kind = r.kind as 'location' | 'service';
    return {
      id: r.id,
      segment: publicSegments(r)[locale],
      kind,
      typeName: name(r.typeNameEs, r.typeNameEn),
      title: localizedText(r.titleEs, r.titleEn, textLocale) ?? '',
      textLocale,
      area:
        kind === 'location'
          ? { zone: r.zoneNameEs && r.zoneNameEn ? name(r.zoneNameEs, r.zoneNameEn) : null }
          : r.coversAllMiami || !serviceZones.get(r.id)?.length
            ? { all: true }
            : { zones: serviceZones.get(r.id)! },
      capacity: kind === 'location' ? r.capacity : null,
      priceCents: r.priceCents,
      minHours: r.minHours,
      founder: r.founderNumber !== null,
      cover: covers.get(r.id) ?? null,
      freeOnDate: free ? (free.get(r.id) ?? false) : null,
    };
  });

  const points =
    f.view === 'map'
      ? sorted.flatMap((r): ExploreMapPoint[] =>
          r.kind === 'location' && r.approxLat !== null && r.approxLng !== null
            ? [
                {
                  id: r.id,
                  segment: publicSegments(r)[locale],
                  title: localizedText(r.titleEs, r.titleEn, listingTextLocale({ ...r, primaryLocale: r.primaryLocale as Locale }, locale)) ?? '',
                  lat: Number(r.approxLat),
                  lng: Number(r.approxLng),
                  priceCents: r.priceCents,
                },
              ]
            : [],
        )
      : [];

  return { cards, total: sorted.length, page, pages, counts, points };
}

/** Whether a booking of each listing's minimum length can start on `date` (Miami). */
async function freeOnDate(rows: { id: string; minHours: number | null }[], date: string, now: Date): Promise<Map<string, boolean>> {
  const result = new Map<string, boolean>();
  if (rows.length === 0) return result;
  const ids = rows.map((r) => r.id);
  // Two days: a range that starts on `date` may run past midnight.
  const from = startOfDayIn(date);
  const to = startOfDayIn(addDays(date, 2));
  const [hours, blocks] = await Promise.all([
    db
      .select({ listingId: listingWeeklyHours.listingId, weekday: listingWeeklyHours.weekday, startMinute: listingWeeklyHours.startMinute, durationMinutes: listingWeeklyHours.durationMinutes })
      .from(listingWeeklyHours)
      .where(inArray(listingWeeklyHours.listingId, ids)),
    db
      .select({ listingId: listingCalendarBlocks.listingId, start: listingCalendarBlocks.startsAt, end: listingCalendarBlocks.blockedUntil })
      .from(listingCalendarBlocks)
      .where(
        and(
          inArray(listingCalendarBlocks.listingId, ids),
          lt(listingCalendarBlocks.startsAt, to.toISOString()),
          gt(listingCalendarBlocks.blockedUntil, from.toISOString()),
        ),
      ),
  ]);
  const hoursBy = groupBy(hours, (h) => h.listingId);
  const busyBy = groupBy(blocks, (b) => b.listingId);
  for (const r of rows) {
    const weekly: WeeklyRange[] = hoursBy.get(r.id) ?? [];
    const busy: Interval[] = (busyBy.get(r.id) ?? []).map((b) => ({ start: new Date(b.start), end: new Date(b.end) }));
    const minMinutes = minBookingMinutes(r.minHours);
    const ranges = bookableRanges(freeIntervals(openWindows(weekly, date, 2), busy), minMinutes, now);
    result.set(r.id, rangesStartingOn(date, ranges, minMinutes).length > 0);
  }
  return result;
}

function groupBy<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items) {
    const list = out.get(keyOf(item));
    if (list) list.push(item);
    else out.set(keyOf(item), [item]);
  }
  return out;
}

/** First approved photo of each listing. */
async function coversFor(ids: string[]): Promise<Map<string, PublicPhoto>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .selectDistinctOn([listingPhotos.listingId], {
      listingId: listingPhotos.listingId,
      id: listingPhotos.id,
      width: listingPhotos.width,
      height: listingPhotos.height,
    })
    .from(listingPhotos)
    .where(and(inArray(listingPhotos.listingId, ids), eq(listingPhotos.approved, true)))
    .orderBy(asc(listingPhotos.listingId), asc(listingPhotos.position));
  return new Map(
    rows.map((p) => [
      p.listingId,
      {
        id: p.id,
        width: p.width,
        height: p.height,
        src: Object.fromEntries(
          PHOTO_WIDTHS.map((w) => [w, publicStorageUrl('listing-photos', photoVariantPath(p.listingId, p.id, w))]),
        ) as PublicPhoto['src'],
      },
    ]),
  );
}

async function serviceZonesFor(ids: string[], locale: Locale): Promise<Map<string, string[]>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ listingId: listingServiceZones.listingId, nameEs: listingZones.nameEs, nameEn: listingZones.nameEn })
    .from(listingServiceZones)
    .innerJoin(listingZones, eq(listingZones.key, listingServiceZones.zoneKey))
    .where(inArray(listingServiceZones.listingId, ids))
    .orderBy(asc(listingZones.sortOrder));
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const name = locale === 'en' ? r.nameEn : r.nameEs;
    out.set(r.listingId, [...(out.get(r.listingId) ?? []), name]);
  }
  return out;
}

/**
 * Filter options: active types and zones, in display order, in the visitor's language. Each type
 * carries the slug of its category page in that language.
 */
export async function exploreOptions(locale: Locale) {
  const [types, zones] = await Promise.all([
    db
      .select({
        key: listingTypes.key,
        kind: listingTypes.kind,
        nameEs: listingTypes.nameEs,
        nameEn: listingTypes.nameEn,
        slugEs: listingTypes.slugEs,
        slugEn: listingTypes.slugEn,
      })
      .from(listingTypes)
      .where(eq(listingTypes.active, true))
      .orderBy(asc(listingTypes.kind), asc(listingTypes.sortOrder), asc(listingTypes.nameEs)),
    db
      .select({ key: listingZones.key, nameEs: listingZones.nameEs, nameEn: listingZones.nameEn })
      .from(listingZones)
      .where(eq(listingZones.active, true))
      .orderBy(asc(listingZones.sortOrder), asc(listingZones.nameEs)),
  ]);
  const name = (r: { nameEs: string; nameEn: string }) => (locale === 'en' ? r.nameEn : r.nameEs);
  return {
    types: types.map((t) => ({
      key: t.key,
      kind: t.kind as 'location' | 'service',
      name: name(t),
      slug: locale === 'en' ? t.slugEn : t.slugEs,
    })),
    zones: zones.map((z) => ({ key: z.key, name: name(z) })),
  };
}

export interface CategoryPage {
  key: string;
  kind: 'location' | 'service';
  name: string;
  slugs: Record<Locale, string>;
  /** Texts written by the team; null = the generic text of the page. */
  title: string | null;
  intro: string | null;
}

/**
 * Category page by its slug (N5): an active type whose slug in either language matches. The page
 * redirects when the slug is the other language's (language switcher, shared links).
 */
export async function getCategoryPage(slug: string, locale: Locale): Promise<CategoryPage | null> {
  const [t] = await db
    .select({
      key: listingTypes.key,
      kind: listingTypes.kind,
      nameEs: listingTypes.nameEs,
      nameEn: listingTypes.nameEn,
      slugEs: listingTypes.slugEs,
      slugEn: listingTypes.slugEn,
      pageTitleEs: listingTypes.pageTitleEs,
      pageTitleEn: listingTypes.pageTitleEn,
      pageIntroEs: listingTypes.pageIntroEs,
      pageIntroEn: listingTypes.pageIntroEn,
    })
    .from(listingTypes)
    .where(and(eq(listingTypes.active, true), or(eq(listingTypes.slugEs, slug), eq(listingTypes.slugEn, slug))))
    // A slug may exist in both columns (e.g. "catering"): prefer the visitor's language.
    .orderBy(sql`${locale === 'en' ? listingTypes.slugEn : listingTypes.slugEs} = ${slug} desc`)
    .limit(1);
  if (!t) return null;
  const en = locale === 'en';
  return {
    key: t.key,
    kind: t.kind as 'location' | 'service',
    name: en ? t.nameEn : t.nameEs,
    slugs: { es: t.slugEs, en: t.slugEn },
    title: en ? t.pageTitleEn : t.pageTitleEs,
    intro: en ? t.pageIntroEn : t.pageIntroEs,
  };
}

/** Slug of an active type's category page in one language, or null (inactive or unknown). */
export async function categorySlugFor(key: string, locale: Locale): Promise<string | null> {
  const [t] = await db
    .select({ slugEs: listingTypes.slugEs, slugEn: listingTypes.slugEn })
    .from(listingTypes)
    .where(and(eq(listingTypes.key, key), eq(listingTypes.active, true)));
  return t ? (locale === 'en' ? t.slugEn : t.slugEs) : null;
}

/** Category pages for the sitemap: active types with at least one listing in Explore. */
export async function listSitemapCategories(): Promise<Record<Locale, string>[]> {
  const rows = await db
    .selectDistinct({ slugEs: listingTypes.slugEs, slugEn: listingTypes.slugEn })
    .from(listingTypes)
    .innerJoin(listings, eq(listings.typeKey, listingTypes.key))
    .innerJoin(accounts, eq(accounts.id, listings.hostUserId))
    .where(
      and(
        eq(listingTypes.active, true),
        publicListingCondition(),
        sql`exists (select 1 from ${listingWeeklyHours} w where w.listing_id = "listings"."id")`,
      ),
    );
  return rows.map((r) => ({ es: r.slugEs, en: r.slugEn }));
}

export interface LandingTile {
  key: string;
  kind: 'location' | 'service';
  name: string;
  slug: string;
  count: number;
  cover: PublicPhoto | null;
}

/**
 * Data of the landing (N5 part 3): the best listings by ranking, the categories with listings
 * (with the cover of their best listing) and every active category for the links below.
 */
export async function landingData(locale: Locale, now = new Date()) {
  const [options, featured, visible] = await Promise.all([
    exploreOptions(locale),
    searchListings(DEFAULT_FILTERS, locale, now),
    db
      .select({ id: listings.id, typeKey: listings.typeKey, score: listingRankings.score })
      .from(listings)
      .innerJoin(accounts, eq(accounts.id, listings.hostUserId))
      .leftJoin(listingRankings, eq(listingRankings.listingId, listings.id))
      .where(
        and(publicListingCondition(), sql`exists (select 1 from ${listingWeeklyHours} w where w.listing_id = "listings"."id")`),
      ),
  ]);
  const tiles = categoryTiles(
    options.types.map((t, i) => ({ key: t.key, sortOrder: i })),
    visible.map((v) => ({ id: v.id, typeKey: v.typeKey, score: v.score === null ? null : Number(v.score) })),
  );
  const covers = await coversFor(tiles.map((t) => t.coverListingId));
  const typeBy = new Map(options.types.map((t) => [t.key, t]));
  return {
    featured: featured.cards.slice(0, LANDING_FEATURED),
    tiles: tiles.map((t): LandingTile => {
      const type = typeBy.get(t.typeKey)!;
      return { key: type.key, kind: type.kind, name: type.name, slug: type.slug, count: t.count, cover: covers.get(t.coverListingId) ?? null };
    }),
    types: options.types,
    zones: options.zones,
  };
}

export const LANDING_FEATURED = 4;
