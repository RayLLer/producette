import 'server-only';
import { hasInstantConsent, recordInstantConsent } from '@/lib/server/contracts';
import { webcrypto } from 'node:crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/server/db';
import {
  listingFeatureLinks,
  listingFeatures,
  listingLocations,
  listingServiceZones,
  listingTypes,
  listingZones,
  listings,
} from '@/lib/server/db/generated/schema';
import type { Viewer } from '@/lib/server/auth';
import { getHostState } from '@/lib/server/host';
import { approximateAreaCenter, type LatLng } from '@/lib/domain/approximate-area';
import { isInMiamiArea, type ListingDraft, type ListingStatus } from '@/lib/domain/listings';
import { editsLive } from '@/lib/domain/listing-revisions';
import { BUFFER_DEFAULT_MINUTES, type WeeklyRange } from '@/lib/domain/availability';
import { getWeeklyHours, saveSchedule } from '@/lib/server/calendar';
import { saveLiveEdits, type RevisionError } from '@/lib/server/listing-revisions';
import type { ListingKind } from '@/lib/domain/catalog';

/** Statuses the Host can edit in this stage (review and publishing arrive in N3, part 4). */
const EDITABLE: readonly ListingStatus[] = ['draft', 'rejected'];

const secureRandom = () => webcrypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

export interface MyListingRow {
  id: string;
  kind: ListingKind;
  typeKey: string;
  status: ListingStatus;
  title: string;
  updatedAt: string;
}

/** True once the Host has at least one listing published (Host panel checklist). */
export async function hasPublishedListing(hostUserId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: listings.id })
    .from(listings)
    .where(and(eq(listings.hostUserId, hostUserId), eq(listings.status, 'published')))
    .limit(1);
  return Boolean(row);
}

/** "Mis publicaciones": the Host's own listings, newest first. */
export async function listMyListings(hostUserId: string): Promise<MyListingRow[]> {
  const rows = await db
    .select({
      id: listings.id,
      kind: listings.kind,
      typeKey: listings.typeKey,
      status: listings.status,
      primaryLocale: listings.primaryLocale,
      titleEs: listings.titleEs,
      titleEn: listings.titleEn,
      updatedAt: listings.updatedAt,
    })
    .from(listings)
    .where(eq(listings.hostUserId, hostUserId))
    .orderBy(desc(listings.updatedAt));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as ListingKind,
    typeKey: r.typeKey,
    status: r.status as ListingStatus,
    title: (r.primaryLocale === 'en' ? r.titleEn : r.titleEs) ?? '',
    updatedAt: r.updatedAt,
  }));
}

export interface MyListing {
  id: string;
  kind: ListingKind;
  typeKey: string;
  status: ListingStatus;
  primaryLocale: 'es' | 'en';
  texts: Record<
    | 'titleEs' | 'titleEn' | 'descriptionEs' | 'descriptionEn' | 'rulesEs' | 'rulesEn'
    | 'extrasEs' | 'extrasEn' | 'parkingEs' | 'parkingEn' | 'loadingAccessEs' | 'loadingAccessEn',
    string | null
  >;
  hourlyPriceCents: number | null;
  minHours: number | null;
  dailyPriceCents: number | null;
  overtimeHourlyCents: number | null;
  cleaningFeeCents: number | null;
  capacity: number | null;
  bufferMinutes: number;
  weeklyHours: WeeklyRange[];
  instantBook: boolean;
  hasFilmingPermits: boolean;
  requiresCoi: boolean;
  zoneKey: string | null;
  coversAllMiami: boolean;
  serviceZones: string[];
  featureKeys: string[];
  /** Exact address and pin: only ever returned to the listing's own Host. */
  location: { address: string; lat: number; lng: number } | null;
  ownershipDeclared: boolean;
  rejectionReason: string | null;
  submittedAt: string | null;
  /** Paused by the panel over a report (N5 3c): the reason is the Host's to read. */
  panelPauseReason: string | null;
}

/** One listing of the viewer (null if it does not exist or belongs to someone else). */
export async function getMyListing(hostUserId: string, id: string): Promise<MyListing | null> {
  const [row] = await db
    .select()
    .from(listings)
    .where(and(eq(listings.id, id), eq(listings.hostUserId, hostUserId)));
  if (!row) return null;

  const [[location], zones, features, weeklyHours] = await Promise.all([
    db
      .select({ address: listingLocations.address, lat: listingLocations.lat, lng: listingLocations.lng })
      .from(listingLocations)
      .where(eq(listingLocations.listingId, id)),
    db.select({ key: listingServiceZones.zoneKey }).from(listingServiceZones).where(eq(listingServiceZones.listingId, id)),
    db.select({ key: listingFeatureLinks.featureKey }).from(listingFeatureLinks).where(eq(listingFeatureLinks.listingId, id)),
    getWeeklyHours(id),
  ]);

  return {
    id: row.id,
    kind: row.kind as ListingKind,
    typeKey: row.typeKey,
    status: row.status as ListingStatus,
    primaryLocale: row.primaryLocale === 'en' ? 'en' : 'es',
    texts: {
      titleEs: row.titleEs,
      titleEn: row.titleEn,
      descriptionEs: row.descriptionEs,
      descriptionEn: row.descriptionEn,
      rulesEs: row.rulesEs,
      rulesEn: row.rulesEn,
      extrasEs: row.extrasEs,
      extrasEn: row.extrasEn,
      parkingEs: row.parkingEs,
      parkingEn: row.parkingEn,
      loadingAccessEs: row.loadingAccessEs,
      loadingAccessEn: row.loadingAccessEn,
    },
    hourlyPriceCents: row.hourlyPriceCents,
    minHours: row.minHours,
    dailyPriceCents: row.dailyPriceCents,
    overtimeHourlyCents: row.overtimeHourlyCents,
    cleaningFeeCents: row.cleaningFeeCents,
    capacity: row.capacity,
    bufferMinutes: row.bufferMinutes,
    weeklyHours,
    instantBook: row.instantBook,
    hasFilmingPermits: row.hasFilmingPermits,
    requiresCoi: row.requiresCoi,
    zoneKey: row.zoneKey,
    coversAllMiami: row.coversAllMiami,
    serviceZones: zones.map((z) => z.key),
    featureKeys: features.map((f) => f.key),
    location: location ?? null,
    ownershipDeclared: row.ownershipDeclaredAt !== null,
    rejectionReason: row.rejectionReason,
    submittedAt: row.submittedAt,
    panelPauseReason: row.panelPausedAt !== null ? row.panelPauseReason : null,
  };
}

/** Active catalog for the Host form (types, features, zones), in display order. */
export async function getListingFormCatalog() {
  const [types, features, zones] = await Promise.all([
    db
      .select({ key: listingTypes.key, kind: listingTypes.kind, nameEs: listingTypes.nameEs, nameEn: listingTypes.nameEn })
      .from(listingTypes)
      .where(eq(listingTypes.active, true))
      .orderBy(asc(listingTypes.sortOrder), asc(listingTypes.nameEs)),
    db
      .select({
        key: listingFeatures.key,
        group: listingFeatures.featureGroup,
        appliesTo: listingFeatures.appliesTo,
        nameEs: listingFeatures.nameEs,
        nameEn: listingFeatures.nameEn,
      })
      .from(listingFeatures)
      .where(eq(listingFeatures.active, true))
      .orderBy(asc(listingFeatures.sortOrder), asc(listingFeatures.nameEs)),
    db
      .select({ key: listingZones.key, nameEs: listingZones.nameEs, nameEn: listingZones.nameEn })
      .from(listingZones)
      .where(eq(listingZones.active, true))
      .orderBy(asc(listingZones.sortOrder), asc(listingZones.nameEs)),
  ]);
  return { types, features, zones };
}

export type ListingWriteError =
  | 'notHost'
  | 'typeInvalid'
  | 'notFound'
  | 'notEditable'
  | 'zoneInvalid'
  | 'featureInvalid'
  | 'locationInvalid'
  | RevisionError
  | 'hoursInvalid'
  | 'instantConsentRequired'
  | 'instantConsentName'
  | 'instantConsentTooLong';

/** New draft: kind, type, primary language and title. The rest is filled in the edit form. */
export async function createListingDraft(
  viewer: Viewer,
  input: { kind: ListingKind; typeKey: string; primaryLocale: 'es' | 'en'; title: string },
): Promise<{ ok: true; id: string } | { ok: false; error: ListingWriteError }> {
  const host = await getHostState(viewer.id);
  if (!host.hasHostProfile) return { ok: false, error: 'notHost' };
  const [type] = await db
    .select({ kind: listingTypes.kind })
    .from(listingTypes)
    .where(and(eq(listingTypes.key, input.typeKey), eq(listingTypes.active, true)));
  if (!type || type.kind !== input.kind) return { ok: false, error: 'typeInvalid' };

  const [row] = await db
    .insert(listings)
    .values({
      hostUserId: viewer.id,
      kind: input.kind,
      typeKey: input.typeKey,
      primaryLocale: input.primaryLocale,
      titleEs: input.primaryLocale === 'es' ? input.title : null,
      titleEn: input.primaryLocale === 'en' ? input.title : null,
      bufferMinutes: BUFFER_DEFAULT_MINUTES[input.kind],
    })
    .returning({ id: listings.id });
  return { ok: true, id: row!.id };
}

export interface ListingDetailsInput {
  zoneKey: string | null;
  serviceZones: string[];
  coversAllMiami: boolean;
  featureKeys: string[];
  location: { address: string; lat: number; lng: number } | null;
  /** Weekly hours (N4): applied at once, also on a published listing. */
  weeklyHours: WeeklyRange[];
  /**
   * Reserva Inmediata's advance signature (N8; decision of 2026-12-28): the Host's typed name when
   * they accept the contract template, with the request's IP and browser. Needed while instant
   * book is on and the Host hasn't accepted the current template version.
   */
  instantConsent?: { name: string; ip: string | null; userAgent: string | null } | null;
}

/**
 * Saves the edit form of a listing of the viewer, in one transaction. Drafts and rejected
 * listings are saved whole; published or paused ones follow the rule of saveLiveEdits.
 * Checks ownership and status on the row itself, that every zone and feature is active and fits
 * the kind, and that the pin is in the Miami area. The approximate center is computed only when
 * the exact pin changes (docs/mapa.md), with a secure random source.
 */
export async function saveListingDraft(
  viewer: Viewer,
  id: string,
  draft: ListingDraft,
  details: ListingDetailsInput,
  conn: typeof db | Tx = db, // tests pass an outer transaction to roll everything back
): Promise<{ ok: true; pendingReview?: boolean } | { ok: false; error: ListingWriteError }> {
  return conn.transaction(async (tx) => {
    const [row] = await tx.select().from(listings).where(eq(listings.id, id)).for('update');
    if (!row || row.hostUserId !== viewer.id) return { ok: false as const, error: 'notFound' as const };
    const live = editsLive(row.status as ListingStatus);
    if (!live && !EDITABLE.includes(row.status as ListingStatus)) return { ok: false as const, error: 'notEditable' as const };
    const kind = row.kind as ListingKind;

    // Zones and features must exist, be active and fit the kind.
    const zoneKeys = kind === 'location' ? (details.zoneKey ? [details.zoneKey] : []) : details.coversAllMiami ? [] : details.serviceZones;
    if (zoneKeys.length > 0) {
      const found = await tx
        .select({ key: listingZones.key })
        .from(listingZones)
        .where(and(inArray(listingZones.key, zoneKeys), eq(listingZones.active, true)));
      if (found.length !== new Set(zoneKeys).size) return { ok: false as const, error: 'zoneInvalid' as const };
    }
    const featureKeys = [...new Set(details.featureKeys)];
    if (featureKeys.length > 0) {
      const found = await tx
        .select({ key: listingFeatures.key, appliesTo: listingFeatures.appliesTo })
        .from(listingFeatures)
        .where(and(inArray(listingFeatures.key, featureKeys), eq(listingFeatures.active, true)));
      if (found.length !== featureKeys.length || found.some((f) => f.appliesTo !== 'both' && f.appliesTo !== kind)) {
        return { ok: false as const, error: 'featureInvalid' as const };
      }
    }
    if (kind === 'location' && details.location && !isInMiamiArea(details.location)) {
      return { ok: false as const, error: 'locationInvalid' as const };
    }

    // Reserva Inmediata signs each contract in advance: on only with the current template accepted.
    // Checked before any write (returning an error still commits the transaction).
    if (draft.instantBook && !(await hasInstantConsent(viewer.id, tx))) {
      if (!details.instantConsent) return { ok: false as const, error: 'instantConsentRequired' as const };
      const consent = await recordInstantConsent(tx, viewer.id, details.instantConsent);
      if (!consent.ok) {
        const error = consent.error === 'required' ? 'instantConsentRequired' : consent.error === 'tooLong' ? 'instantConsentTooLong' : 'instantConsentName';
        return { ok: false as const, error };
      }
    }

    // Weekly hours and buffer apply at once, in any status (N4).
    const schedule = await saveSchedule(tx, id, { weeklyHours: details.weeklyHours, bufferMinutes: draft.bufferMinutes });
    if (!schedule.ok) return { ok: false as const, error: 'hoursInvalid' as const };

    // Published or paused: minor fields now, reviewed fields to the open revision (N3 4b).
    if (live) return saveLiveEdits(tx, row, draft, details);

    const locationFields =
      kind === 'location'
        ? { capacity: draft.capacity, cleaningFeeCents: draft.cleaningFeeCents, zoneKey: details.zoneKey }
        : { capacity: null, cleaningFeeCents: null, zoneKey: null, coversAllMiami: details.coversAllMiami };

    await tx
      .update(listings)
      .set({
        primaryLocale: draft.primaryLocale,
        titleEs: draft.titleEs,
        titleEn: draft.titleEn,
        descriptionEs: draft.descriptionEs,
        descriptionEn: draft.descriptionEn,
        rulesEs: draft.rulesEs,
        rulesEn: draft.rulesEn,
        extrasEs: draft.extrasEs,
        extrasEn: draft.extrasEn,
        parkingEs: draft.parkingEs,
        parkingEn: draft.parkingEn,
        loadingAccessEs: draft.loadingAccessEs,
        loadingAccessEn: draft.loadingAccessEn,
        hourlyPriceCents: draft.hourlyPriceCents,
        minHours: draft.minHours,
        dailyPriceCents: draft.dailyPriceCents,
        overtimeHourlyCents: draft.overtimeHourlyCents,
        instantBook: draft.instantBook,
        hasFilmingPermits: draft.hasFilmingPermits,
        requiresCoi: draft.requiresCoi,
        ...locationFields,
      })
      .where(eq(listings.id, id));

    if (kind === 'service') {
      await tx.delete(listingServiceZones).where(eq(listingServiceZones.listingId, id));
      if (!details.coversAllMiami && zoneKeys.length > 0) {
        await tx.insert(listingServiceZones).values([...new Set(zoneKeys)].map((zoneKey) => ({ listingId: id, zoneKey })));
      }
    }

    await tx.delete(listingFeatureLinks).where(eq(listingFeatureLinks.listingId, id));
    if (featureKeys.length > 0) {
      await tx.insert(listingFeatureLinks).values(featureKeys.map((featureKey) => ({ listingId: id, featureKey })));
    }

    if (kind === 'location' && details.location) {
      await saveExactLocation(tx, id, details.location);
    }
    return { ok: true as const };
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Exact pin in its own table; the public center moves only when the pin moves. */
async function saveExactLocation(tx: Tx, id: string, loc: { address: string; lat: number; lng: number }) {
  const [current] = await tx
    .select({ lat: listingLocations.lat, lng: listingLocations.lng })
    .from(listingLocations)
    .where(eq(listingLocations.listingId, id));
  const moved = !current || current.lat !== loc.lat || current.lng !== loc.lng;

  await tx
    .insert(listingLocations)
    .values({ listingId: id, address: loc.address, lat: loc.lat, lng: loc.lng })
    .onConflictDoUpdate({ target: listingLocations.listingId, set: { address: loc.address, lat: loc.lat, lng: loc.lng } });

  if (moved) {
    const center: LatLng = approximateAreaCenter({ lat: loc.lat, lng: loc.lng }, secureRandom);
    await tx.update(listings).set({ approxLat: center.lat, approxLng: center.lng }).where(eq(listings.id, id));
  }
}
