import 'server-only';
import { and, asc, eq, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import {
  accounts,
  hostStripeAccounts,
  listingFeatureLinks,
  listingFeatures,
  listingPhotos,
  listingServiceZones,
  listingTypes,
  listingWeeklyHours,
  listingZones,
  listings,
  profiles,
} from '@/lib/server/db/generated/schema';
import { listingAvailability } from '@/lib/server/calendar';
import { publicStorageUrl } from '@/lib/server/supabase-admin';
import { initialsFor, publicHostName } from '@/lib/domain/account-display';
import { PHOTO_WIDTHS, photoVariantPath } from '@/lib/domain/photos';
import {
  bookableRanges,
  daysWithFreeTime,
  listingSegment,
  listingTextLocale,
  localizedText,
  minBookingMinutes,
  rangesStartingOn,
  type Locale,
} from '@/lib/domain/public-listing';
import { monthGrid } from '@/lib/domain/calendar-view';
import { addDays, calendarDateIn } from '@/lib/domain/time-zone';
import type { Interval } from '@/lib/domain/availability';

// Public data of listings (N5; docs/explorar.md → Ficha): no session, so this module only ever
// returns what anyone may see. Never the exact address, never the Host's account data beyond
// their public name and founder number, and only approved photos.

/** A listing anyone may see: published, by a Host with verified identity and an active account. */
export function publicListingCondition(): SQL {
  return and(
    eq(listings.status, 'published'),
    isNotNull(accounts.identityVerifiedAt),
    isNull(accounts.anonymizedAt),
  )!;
}

export interface PublicPhoto {
  id: string;
  width: number;
  height: number;
  src: Record<(typeof PHOTO_WIDTHS)[number], string>;
}

export interface PublicListing {
  id: string;
  /** URL segment (slug of the title in each language + id): /<locale>/listings/<segment>. */
  segments: Record<Locale, string>;
  kind: 'location' | 'service';
  typeKey: string;
  typeName: string;
  /** Slug of the type's category page in the viewer's language, or null if the type is inactive. */
  typeSlug: string | null;
  /** Language of the texts below; differs from the viewer's when the Host did not write it. */
  textLocale: Locale;
  title: string;
  description: string;
  rules: string | null;
  extras: string | null;
  parking: string | null;
  loadingAccess: string | null;
  hourlyPriceCents: number | null;
  minHours: number | null;
  dailyPriceCents: number | null;
  overtimeHourlyCents: number | null;
  cleaningFeeCents: number | null;
  capacity: number | null;
  hasFilmingPermits: boolean;
  requiresCoi: boolean;
  zoneName: string | null;
  /** Center of the approximate area (never the exact point). */
  approxCenter: { lat: number; lng: number } | null;
  coversAllMiami: boolean;
  serviceZones: string[];
  amenities: string[];
  equipment: string[];
  photos: PublicPhoto[];
  /** Public name ("Marcos L.") and the id of the Host profile, for /hosts/<profileId>. Never the account id. */
  host: { profileId: string | null; name: string | null; initials: string; founderNumber: number | null };
  hasWeeklyHours: boolean;
  publishedAt: string | null;
  /**
   * Reserva Inmediata is offered: the Host turned it on and can be paid right now (Stripe payouts
   * active; decision of 2026-12-21: hidden otherwise). The server checks it again on booking.
   */
  instantBook: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getPublicListing(
  id: string,
  viewerLocale: Locale,
  conn: typeof db | Tx = db, // tests pass an outer transaction to roll everything back
): Promise<PublicListing | null> {
  if (!UUID.test(id)) return null;
  const [row] = await conn
    .select({
      l: listings,
      typeNameEs: listingTypes.nameEs,
      typeNameEn: listingTypes.nameEn,
      typeSlugEs: listingTypes.slugEs,
      typeSlugEn: listingTypes.slugEn,
      typeActive: listingTypes.active,
      zoneNameEs: listingZones.nameEs,
      zoneNameEn: listingZones.nameEn,
      hostProfileId: profiles.id,
      hostName: profiles.displayName,
      founderNumber: profiles.founderNumber,
      hasWeeklyHours: sql<boolean>`exists (select 1 from ${listingWeeklyHours} w where w.listing_id = "listings"."id")`,
      hostTransfers: hostStripeAccounts.transfersStatus,
    })
    .from(listings)
    .innerJoin(accounts, eq(accounts.id, listings.hostUserId))
    .leftJoin(hostStripeAccounts, eq(hostStripeAccounts.userId, listings.hostUserId))
    .innerJoin(listingTypes, eq(listingTypes.key, listings.typeKey))
    .leftJoin(listingZones, eq(listingZones.key, listings.zoneKey))
    .leftJoin(profiles, and(eq(profiles.userId, listings.hostUserId), eq(profiles.segment, 'host')))
    .where(and(eq(listings.id, id), publicListingCondition()));
  if (!row) return null;
  const l = row.l;

  const [photos, features, zones] = await Promise.all([
    conn
      .select({ id: listingPhotos.id, width: listingPhotos.width, height: listingPhotos.height })
      .from(listingPhotos)
      .where(and(eq(listingPhotos.listingId, id), eq(listingPhotos.approved, true)))
      .orderBy(asc(listingPhotos.position)),
    conn
      .select({ group: listingFeatures.featureGroup, nameEs: listingFeatures.nameEs, nameEn: listingFeatures.nameEn })
      .from(listingFeatureLinks)
      .innerJoin(listingFeatures, eq(listingFeatures.key, listingFeatureLinks.featureKey))
      .where(eq(listingFeatureLinks.listingId, id))
      .orderBy(asc(listingFeatures.sortOrder)),
    conn
      .select({ nameEs: listingZones.nameEs, nameEn: listingZones.nameEn })
      .from(listingServiceZones)
      .innerJoin(listingZones, eq(listingZones.key, listingServiceZones.zoneKey))
      .where(eq(listingServiceZones.listingId, id))
      .orderBy(asc(listingZones.sortOrder)),
  ]);

  // Catalog names (types, zones, features) are ours: always in the viewer's language.
  const name = (es: string, en: string) => (viewerLocale === 'en' ? en : es);
  const primaryLocale = l.primaryLocale as Locale;
  const textLocale = listingTextLocale({ ...l, primaryLocale }, viewerLocale);
  const text = (es: string | null, en: string | null) => localizedText(es, en, textLocale);

  return {
    id: l.id,
    segments: publicSegments(l),
    kind: l.kind as 'location' | 'service',
    typeKey: l.typeKey,
    typeName: name(row.typeNameEs, row.typeNameEn),
    typeSlug: row.typeActive ? name(row.typeSlugEs, row.typeSlugEn) : null,
    textLocale,
    title: text(l.titleEs, l.titleEn) ?? '',
    description: text(l.descriptionEs, l.descriptionEn) ?? '',
    rules: text(l.rulesEs, l.rulesEn),
    extras: text(l.extrasEs, l.extrasEn),
    parking: text(l.parkingEs, l.parkingEn),
    loadingAccess: text(l.loadingAccessEs, l.loadingAccessEn),
    hourlyPriceCents: l.hourlyPriceCents,
    minHours: l.minHours,
    dailyPriceCents: l.dailyPriceCents,
    overtimeHourlyCents: l.overtimeHourlyCents,
    cleaningFeeCents: l.cleaningFeeCents,
    capacity: l.capacity,
    hasFilmingPermits: l.hasFilmingPermits,
    requiresCoi: l.requiresCoi,
    zoneName: row.zoneNameEs && row.zoneNameEn ? name(row.zoneNameEs, row.zoneNameEn) : null,
    approxCenter: l.approxLat !== null && l.approxLng !== null ? { lat: l.approxLat, lng: l.approxLng } : null,
    coversAllMiami: l.coversAllMiami,
    serviceZones: zones.map((z) => name(z.nameEs, z.nameEn)),
    amenities: features.filter((f) => f.group === 'amenity').map((f) => name(f.nameEs, f.nameEn)),
    equipment: features.filter((f) => f.group === 'equipment').map((f) => name(f.nameEs, f.nameEn)),
    photos: photos.map((p) => ({
      ...p,
      src: Object.fromEntries(
        PHOTO_WIDTHS.map((w) => [w, publicStorageUrl('listing-photos', photoVariantPath(id, p.id, w))]),
      ) as PublicPhoto['src'],
    })),
    host: {
      profileId: row.hostProfileId,
      name: publicHostName(row.hostName),
      initials: initialsFor(publicHostName(row.hostName)),
      founderNumber: row.founderNumber,
    },
    hasWeeklyHours: row.hasWeeklyHours,
    instantBook: l.instantBook && Boolean(l.hourlyPriceCents) && row.hostTransfers === 'active',
    publishedAt: l.publishedAt,
  };
}

export interface PublicMonth {
  /** 'YYYY-MM' of the selected date. */
  month: string;
  /** Monday-first grid: null for the blanks before day 1. */
  cells: (string | null)[];
  /** Days where a booking of the minimum length can start. */
  freeDays: string[];
  /** Ranges where a booking can start on the selected date. */
  ranges: Interval[];
}

/** Free time of a public listing in the month of `date` (the caller checked it is public). */
export async function getPublicMonth(listing: Pick<PublicListing, 'id' | 'minHours'>, date: string, now = new Date()): Promise<PublicMonth> {
  const month = date.slice(0, 7);
  const today = calendarDateIn(now);
  const cells = monthGrid(month);
  const days = cells.filter((d): d is string => d !== null);
  const from = days[0]! < today ? today : days[0]!;
  const last = days[days.length - 1]!;
  const span = Math.round((Date.parse(addDays(last, 1)) - Date.parse(from)) / 86_400_000) + 1; // one more: nights past midnight
  const minMinutes = minBookingMinutes(listing.minHours);
  const ranges = from > last ? [] : bookableRanges(await listingAvailability(listing.id, from, span), minMinutes, now);
  return {
    month,
    cells,
    freeDays: [...daysWithFreeTime(days, ranges, minMinutes)],
    ranges: rangesStartingOn(date, ranges, minMinutes),
  };
}

/** Listings for the sitemap: public and with weekly hours (the ones Explore shows). */
export async function listSitemapListings(): Promise<{ id: string; updatedAt: string; segments: Record<Locale, string> }[]> {
  const rows = await db
    .select({
      id: listings.id,
      updatedAt: listings.updatedAt,
      primaryLocale: listings.primaryLocale,
      titleEs: listings.titleEs,
      titleEn: listings.titleEn,
      descriptionEs: listings.descriptionEs,
      descriptionEn: listings.descriptionEn,
    })
    .from(listings)
    .innerJoin(accounts, eq(accounts.id, listings.hostUserId))
    .where(and(publicListingCondition(), sql`exists (select 1 from ${listingWeeklyHours} w where w.listing_id = "listings"."id")`))
    .orderBy(asc(listings.id));
  return rows.map((r) => ({ id: r.id, updatedAt: r.updatedAt, segments: publicSegments(r) }));
}

/** Readable URL segment of a listing in each language (its title as the visitor would see it). */
export function publicSegments(l: {
  id: string;
  primaryLocale: string;
  titleEs: string | null;
  titleEn: string | null;
  descriptionEs: string | null;
  descriptionEn: string | null;
}): Record<Locale, string> {
  const primaryLocale = l.primaryLocale as Locale;
  const segment = (v: Locale) =>
    listingSegment(localizedText(l.titleEs, l.titleEn, listingTextLocale({ ...l, primaryLocale }, v)) ?? '', l.id);
  return { es: segment('es'), en: segment('en') };
}
