import 'server-only';
import { webcrypto } from 'node:crypto';
import { and, asc, count, eq, inArray, sql } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import {
  listingFeatureLinks,
  listingLocations,
  listingPhotos,
  listingRevisions,
  listingServiceZones,
  listings,
  profiles,
} from '@/lib/server/db/generated/schema';
import { logAudit, type PanelViewer, type Viewer } from '@/lib/server/auth';
import { notify } from '@/lib/server/notifications';
import { supabaseAdmin } from '@/lib/server/supabase-admin';
import { approximateAreaCenter } from '@/lib/domain/approximate-area';
import { MIN_PHOTOS, type ListingDraft, type ListingStatus } from '@/lib/domain/listings';
import { revisionHasSomethingToReview, statusAfterRevisionApproval } from '@/lib/domain/listing-reports';
import { rankListings } from '@/lib/server/ranking';
import { PHOTO_WIDTHS, photoVariantPath } from '@/lib/domain/photos';
import {
  canChangeRevision,
  editsLive,
  reviewedChanges,
  type ReviewedFields,
  type ReviewedGroup,
  type RevisionStatus,
} from '@/lib/domain/listing-revisions';
import type { ListingKind } from '@/lib/domain/catalog';

// Editing published listings (N3, part 4b; docs/publicaciones.md → Editar una publicada).
// Minor fields go straight to the listing; reviewed fields (texts, zone and address, service
// zones) and new photos wait in the listing's open revision until the panel approves it.

const secureRandom = () => webcrypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
type RevisionRow = typeof listingRevisions.$inferSelect;

export type RevisionError = 'notFound' | 'wrongStatus' | 'revisionInReview' | 'nothingToReview' | 'incomplete' | 'tooFewPhotos';

/** What the public sees today for the reviewed fields. */
async function liveFields(tx: Tx | typeof db, listing: typeof listings.$inferSelect): Promise<ReviewedFields> {
  const [[loc], zones] = await Promise.all([
    tx.select().from(listingLocations).where(eq(listingLocations.listingId, listing.id)),
    tx.select({ key: listingServiceZones.zoneKey }).from(listingServiceZones).where(eq(listingServiceZones.listingId, listing.id)),
  ]);
  return {
    primaryLocale: listing.primaryLocale === 'en' ? 'en' : 'es',
    titleEs: listing.titleEs,
    titleEn: listing.titleEn,
    descriptionEs: listing.descriptionEs,
    descriptionEn: listing.descriptionEn,
    zoneKey: listing.zoneKey,
    address: loc?.address ?? null,
    lat: loc?.lat ?? null,
    lng: loc?.lng ?? null,
    coversAllMiami: listing.coversAllMiami,
    serviceZones: zones.map((z) => z.key),
  };
}

function revisionFields(r: RevisionRow): ReviewedFields {
  return {
    primaryLocale: r.primaryLocale === 'en' ? 'en' : 'es',
    titleEs: r.titleEs,
    titleEn: r.titleEn,
    descriptionEs: r.descriptionEs,
    descriptionEn: r.descriptionEn,
    zoneKey: r.zoneKey,
    address: r.address,
    lat: r.lat,
    lng: r.lng,
    coversAllMiami: r.coversAllMiami,
    serviceZones: r.serviceZones,
  };
}

async function openRevision(tx: Tx | typeof db, listingId: string): Promise<RevisionRow | null> {
  const [row] = await tx
    .select()
    .from(listingRevisions)
    .where(and(eq(listingRevisions.listingId, listingId), inArray(listingRevisions.status, ['draft', 'in_review'])));
  return row ?? null;
}

async function pendingPhotoCount(tx: Tx | typeof db, listingId: string): Promise<number> {
  const [row] = await tx
    .select({ n: count() })
    .from(listingPhotos)
    .where(and(eq(listingPhotos.listingId, listingId), eq(listingPhotos.approved, false)));
  return row?.n ?? 0;
}

const revisionValues = (f: ReviewedFields) => ({
  primaryLocale: f.primaryLocale,
  titleEs: f.titleEs,
  titleEn: f.titleEn,
  descriptionEs: f.descriptionEs,
  descriptionEn: f.descriptionEn,
  zoneKey: f.zoneKey,
  address: f.address,
  lat: f.lat,
  lng: f.lng,
  coversAllMiami: f.coversAllMiami,
  serviceZones: f.serviceZones,
});

/**
 * Saves the form of a published or paused listing inside the caller's transaction (the listing
 * row is already locked and validated by saveListingDraft). Returns whether something waits for
 * review after this save.
 */
export async function saveLiveEdits(
  tx: Tx,
  listing: typeof listings.$inferSelect,
  draft: ListingDraft,
  details: { zoneKey: string | null; serviceZones: string[]; coversAllMiami: boolean; featureKeys: string[]; location: { address: string; lat: number; lng: number } | null },
): Promise<{ ok: true; pendingReview: boolean } | { ok: false; error: RevisionError }> {
  const kind = listing.kind as ListingKind;
  const id = listing.id;

  // 1. Reviewed fields: compared with the live version; differences wait in the open revision.
  const live = await liveFields(tx, listing);
  const edit: ReviewedFields = {
    primaryLocale: draft.primaryLocale,
    titleEs: draft.titleEs,
    titleEn: draft.titleEn,
    descriptionEs: draft.descriptionEs,
    descriptionEn: draft.descriptionEn,
    zoneKey: kind === 'location' ? details.zoneKey : null,
    address: kind === 'location' ? (details.location?.address ?? live.address) : null,
    lat: kind === 'location' ? (details.location?.lat ?? live.lat) : null,
    lng: kind === 'location' ? (details.location?.lng ?? live.lng) : null,
    coversAllMiami: kind === 'service' ? details.coversAllMiami : false,
    serviceZones: kind === 'service' && !details.coversAllMiami ? [...new Set(details.serviceZones)] : [],
  };
  const changes = reviewedChanges(live, edit);
  const open = await openRevision(tx, id);

  // While the panel reviews it, the reviewed fields stay as they were sent: refuse before writing.
  if (open?.status === 'in_review' && reviewedChanges(revisionFields(open), edit).length > 0) {
    return { ok: false, error: 'revisionInReview' };
  }

  // 2. Applied immediately (decision of 2026-12-13).
  await tx
    .update(listings)
    .set({
      rulesEs: draft.rulesEs,
      rulesEn: draft.rulesEn,
      extrasEs: draft.extrasEs,
      extrasEn: draft.extrasEn,
      hourlyPriceCents: draft.hourlyPriceCents,
      minHours: draft.minHours,
      dailyPriceCents: draft.dailyPriceCents,
      overtimeHourlyCents: draft.overtimeHourlyCents,
      instantBook: draft.instantBook,
      requiresCoi: draft.requiresCoi,
      ...(kind === 'location'
        ? {
            capacity: draft.capacity,
            cleaningFeeCents: draft.cleaningFeeCents,
            parkingEs: draft.parkingEs,
            parkingEn: draft.parkingEn,
            loadingAccessEs: draft.loadingAccessEs,
            loadingAccessEn: draft.loadingAccessEn,
            hasFilmingPermits: draft.hasFilmingPermits,
          }
        : {}),
    })
    .where(eq(listings.id, id));
  const featureKeys = [...new Set(details.featureKeys)];
  await tx.delete(listingFeatureLinks).where(eq(listingFeatureLinks.listingId, id));
  if (featureKeys.length > 0) {
    await tx.insert(listingFeatureLinks).values(featureKeys.map((featureKey) => ({ listingId: id, featureKey })));
  }

  if (open?.status === 'in_review') return { ok: true, pendingReview: true };


  const pendingPhotos = await pendingPhotoCount(tx, id);
  if (changes.length === 0 && pendingPhotos === 0) {
    if (open) await tx.update(listingRevisions).set({ status: 'discarded' }).where(eq(listingRevisions.id, open.id));
    return { ok: true, pendingReview: false };
  }

  // The approximate center is computed once, when the pin moves (docs/mapa.md).
  const previousPin = open && open.lat !== null ? { lat: open.lat, lng: open.lng, approxLat: open.approxLat, approxLng: open.approxLng } : null;
  let approx: { approxLat: number | null; approxLng: number | null } = { approxLat: null, approxLng: null };
  if (kind === 'location' && edit.lat !== null && edit.lng !== null && (edit.lat !== live.lat || edit.lng !== live.lng)) {
    if (previousPin && previousPin.lat === edit.lat && previousPin.lng === edit.lng && previousPin.approxLat !== null) {
      approx = { approxLat: previousPin.approxLat, approxLng: previousPin.approxLng };
    } else {
      const c = approximateAreaCenter({ lat: edit.lat, lng: edit.lng }, secureRandom);
      approx = { approxLat: c.lat, approxLng: c.lng };
    }
  }

  if (open) {
    await tx.update(listingRevisions).set({ ...revisionValues(edit), ...approx }).where(eq(listingRevisions.id, open.id));
  } else {
    await tx.insert(listingRevisions).values({ listingId: id, ...revisionValues(edit), ...approx });
  }
  return { ok: true, pendingReview: true };
}

/** A new photo of a live listing joins the open revision (created from the live version). */
export async function ensureRevisionForPhotos(tx: Tx, listingId: string): Promise<{ ok: true } | { ok: false; error: RevisionError }> {
  const [listing] = await tx.select().from(listings).where(eq(listings.id, listingId)).for('update');
  if (!listing) return { ok: false, error: 'notFound' };
  const open = await openRevision(tx, listingId);
  if (open?.status === 'in_review') return { ok: false, error: 'revisionInReview' };
  if (!open) await tx.insert(listingRevisions).values({ listingId, ...revisionValues(await liveFields(tx, listing)) });
  return { ok: true };
}

export interface RevisionView {
  id: string;
  status: RevisionStatus;
  rejectionReason: string | null;
  submittedAt: string | null;
  fields: ReviewedFields;
  changed: ReviewedGroup[];
  newPhotos: number;
}

/** The open revision of a listing, as its Host sees it (null when there is none). */
export async function getRevisionView(listingId: string): Promise<RevisionView | null> {
  const open = await openRevision(db, listingId);
  if (!open) return null;
  const [listing] = await db.select().from(listings).where(eq(listings.id, listingId));
  if (!listing) return null;
  const fields = revisionFields(open);
  return {
    id: open.id,
    status: open.status as RevisionStatus,
    rejectionReason: open.rejectionReason,
    submittedAt: open.submittedAt,
    fields,
    changed: reviewedChanges(await liveFields(db, listing), fields),
    newPhotos: await pendingPhotoCount(db, listingId),
  };
}

/** "Enviar cambios a revisión" (Host). */
export async function submitRevision(viewer: Viewer, listingId: string): Promise<{ ok: true } | { ok: false; error: RevisionError }> {
  return db.transaction(async (tx) => {
    const [listing] = await tx.select().from(listings).where(eq(listings.id, listingId)).for('update');
    if (!listing || listing.hostUserId !== viewer.id) return { ok: false as const, error: 'notFound' as const };
    if (!editsLive(listing.status as ListingStatus)) return { ok: false as const, error: 'wrongStatus' as const };
    const panelPaused = listing.panelPausedAt !== null;
    let open = await openRevision(tx, listingId);
    // Paused by the panel (N5 3c): it goes to review even if the Host only deleted photos, so
    // there may be no open revision yet: one is opened from the live version.
    if (!open && panelPaused) {
      const [created] = await tx.insert(listingRevisions).values({ listingId, ...revisionValues(await liveFields(tx, listing)) }).returning();
      open = created ?? null;
    }
    if (!open || !canChangeRevision(open.status as RevisionStatus, 'submit')) return { ok: false as const, error: 'wrongStatus' as const };

    const fields = revisionFields(open);
    const changes = reviewedChanges(await liveFields(tx, listing), fields);
    const pendingPhotos = await pendingPhotoCount(tx, listingId);
    if (!revisionHasSomethingToReview({ changes: changes.length, pendingPhotos, panelPaused })) {
      return { ok: false as const, error: 'nothingToReview' as const };
    }
    // Never back to the public with fewer than MIN_PHOTOS (the Host may have deleted some).
    if (panelPaused && (await approvedPhotoCount(tx, listingId)) + pendingPhotos < MIN_PHOTOS) {
      return { ok: false as const, error: 'tooFewPhotos' as const };
    }
    const es = fields.primaryLocale === 'es';
    const complete =
      Boolean(es ? fields.titleEs : fields.titleEn) &&
      Boolean(es ? fields.descriptionEs : fields.descriptionEn) &&
      (listing.kind === 'location'
        ? Boolean(fields.zoneKey && fields.address && fields.lat !== null)
        : fields.coversAllMiami || fields.serviceZones.length > 0);
    if (!complete) return { ok: false as const, error: 'incomplete' as const };

    await tx
      .update(listingRevisions)
      .set({ status: 'in_review', submittedAt: sql`now()`, rejectionReason: null })
      .where(eq(listingRevisions.id, open.id));
    return { ok: true as const };
  });
}

async function removePhotoFiles(listingId: string, photoIds: string[]) {
  if (photoIds.length === 0) return;
  await supabaseAdmin()
    .storage.from('listing-photos')
    .remove(photoIds.flatMap((p) => PHOTO_WIDTHS.map((w) => photoVariantPath(listingId, p, w))));
}

/** "Descartar cambios" (Host): back to the live version; new photos are deleted. */
export async function discardRevision(viewer: Viewer, listingId: string): Promise<{ ok: true } | { ok: false; error: RevisionError }> {
  const removed = await db.transaction(async (tx) => {
    const [listing] = await tx.select().from(listings).where(eq(listings.id, listingId)).for('update');
    if (!listing || listing.hostUserId !== viewer.id) return { ok: false as const, error: 'notFound' as const };
    const open = await openRevision(tx, listingId);
    if (!open || !canChangeRevision(open.status as RevisionStatus, 'discard')) return { ok: false as const, error: 'wrongStatus' as const };
    const pending = await tx
      .delete(listingPhotos)
      .where(and(eq(listingPhotos.listingId, listingId), eq(listingPhotos.approved, false)))
      .returning({ id: listingPhotos.id });
    await renumberPhotos(tx, listingId);
    await tx.update(listingRevisions).set({ status: 'discarded' }).where(eq(listingRevisions.id, open.id));
    return { ok: true as const, photoIds: pending.map((p) => p.id) };
  });
  if (!removed.ok) return removed;
  await removePhotoFiles(listingId, removed.photoIds);
  return { ok: true };
}

/** Closes gaps in photo positions after removing some. */
async function renumberPhotos(tx: Tx, listingId: string) {
  const rows = await tx
    .select({ id: listingPhotos.id })
    .from(listingPhotos)
    .where(eq(listingPhotos.listingId, listingId))
    .orderBy(asc(listingPhotos.position));
  for (const [position, row] of rows.entries()) {
    await tx.update(listingPhotos).set({ position }).where(eq(listingPhotos.id, row.id));
  }
}

// ── Panel ────────────────────────────────────────────────────────────────────

export interface RevisionQueueItem {
  revisionId: string;
  listingId: string;
  title: string;
  hostName: string | null;
  submittedAt: string | null;
}

export async function listRevisionQueue(): Promise<RevisionQueueItem[]> {
  const rows = await db
    .select({
      revisionId: listingRevisions.id,
      listingId: listingRevisions.listingId,
      primaryLocale: listings.primaryLocale,
      titleEs: listings.titleEs,
      titleEn: listings.titleEn,
      submittedAt: listingRevisions.submittedAt,
      hostName: profiles.displayName,
    })
    .from(listingRevisions)
    .innerJoin(listings, eq(listings.id, listingRevisions.listingId))
    .leftJoin(profiles, and(eq(profiles.userId, listings.hostUserId), eq(profiles.segment, 'host')))
    .where(eq(listingRevisions.status, 'in_review'))
    .orderBy(asc(listingRevisions.submittedAt));
  return rows.map((r) => ({
    revisionId: r.revisionId,
    listingId: r.listingId,
    title: (r.primaryLocale === 'en' ? r.titleEn : r.titleEs) ?? '',
    hostName: r.hostName,
    submittedAt: r.submittedAt,
  }));
}

/** Before and after of a revision, for the panel. */
export async function getRevisionForReview(revisionId: string) {
  const [rev] = await db.select().from(listingRevisions).where(eq(listingRevisions.id, revisionId));
  if (!rev) return null;
  const [listing] = await db.select().from(listings).where(eq(listings.id, rev.listingId));
  if (!listing) return null;
  const [host] = await db
    .select({ name: profiles.displayName })
    .from(profiles)
    .where(and(eq(profiles.userId, listing.hostUserId), eq(profiles.segment, 'host')));
  const before = await liveFields(db, listing);
  const after = revisionFields(rev);
  return {
    revisionId: rev.id,
    listingId: listing.id,
    kind: listing.kind as ListingKind,
    typeKey: listing.typeKey,
    status: rev.status as RevisionStatus,
    submittedAt: rev.submittedAt,
    hostName: host?.name ?? null,
    panelPauseReason: listing.panelPauseReason,
    before,
    after,
    changed: reviewedChanges(before, after),
  };
}

/** Approve: the reviewed fields and new photos become the live version (admin or soporte). */
export async function approveRevision(
  actor: PanelViewer,
  revisionId: string,
  reason: string,
  conn: Tx | typeof db = db,
): Promise<{ ok: true } | { ok: false; error: RevisionError }> {
  return conn.transaction(async (tx) => {
    const [rev] = await tx.select().from(listingRevisions).where(eq(listingRevisions.id, revisionId)).for('update');
    if (!rev) return { ok: false as const, error: 'notFound' as const };
    if (!canChangeRevision(rev.status as RevisionStatus, 'approve')) return { ok: false as const, error: 'wrongStatus' as const };
    const [listing] = await tx.select().from(listings).where(eq(listings.id, rev.listingId)).for('update');
    if (!listing) return { ok: false as const, error: 'notFound' as const };
    const f = revisionFields(rev);

    await tx
      .update(listings)
      .set({
        primaryLocale: f.primaryLocale,
        titleEs: f.titleEs,
        titleEn: f.titleEn,
        descriptionEs: f.descriptionEs,
        descriptionEn: f.descriptionEn,
        ...(listing.kind === 'location'
          ? { zoneKey: f.zoneKey, ...(rev.approxLat !== null ? { approxLat: rev.approxLat, approxLng: rev.approxLng } : {}) }
          : { coversAllMiami: f.coversAllMiami }),
      })
      .where(eq(listings.id, listing.id));
    if (listing.kind === 'location' && f.address && f.lat !== null && f.lng !== null) {
      await tx
        .insert(listingLocations)
        .values({ listingId: listing.id, address: f.address, lat: f.lat, lng: f.lng })
        .onConflictDoUpdate({ target: listingLocations.listingId, set: { address: f.address, lat: f.lat, lng: f.lng } });
    }
    if (listing.kind === 'service') {
      await tx.delete(listingServiceZones).where(eq(listingServiceZones.listingId, listing.id));
      if (!f.coversAllMiami && f.serviceZones.length > 0) {
        await tx.insert(listingServiceZones).values(f.serviceZones.map((zoneKey) => ({ listingId: listing.id, zoneKey })));
      }
    }
    await tx.update(listingPhotos).set({ approved: true }).where(eq(listingPhotos.listingId, listing.id));
    await tx
      .update(listingRevisions)
      .set({ status: 'approved', decidedAt: sql`now()`, rejectionReason: null })
      .where(eq(listingRevisions.id, rev.id));

    // Paused by the panel (N5 3c): approving its review publishes it again.
    const reinstated = listing.panelPausedAt !== null;
    if (reinstated) {
      const status = statusAfterRevisionApproval({ status: listing.status as ListingStatus, panelPaused: true });
      await tx.update(listings).set({ status, panelPausedAt: null, panelPauseReason: null }).where(eq(listings.id, listing.id));
      await rankListings([listing.id], tx);
    }

    await logAudit(tx, {
      actor,
      action: 'listing.changes.approve',
      entityType: 'listing',
      entityId: listing.id,
      reason,
      data: reinstated ? { revisionId: rev.id, from: listing.status, to: 'published', reinstated: true } : { revisionId: rev.id },
    });
    const title = (f.primaryLocale === 'en' ? f.titleEn : f.titleEs) ?? '';
    await notify(tx, {
      userId: listing.hostUserId,
      kind: reinstated ? 'listing-reinstated' : 'listing-changes-approved',
      params: { title },
      link: `/host/listings/${listing.id}`,
      email: true,
    });
    return { ok: true as const };
  });
}

/** Reject: the revision goes back to the Host (status draft) with the reason; nothing is lost. */
export async function rejectRevision(
  actor: PanelViewer,
  revisionId: string,
  reason: string,
  conn: Tx | typeof db = db,
): Promise<{ ok: true } | { ok: false; error: RevisionError }> {
  return conn.transaction(async (tx) => {
    const [rev] = await tx.select().from(listingRevisions).where(eq(listingRevisions.id, revisionId)).for('update');
    if (!rev) return { ok: false as const, error: 'notFound' as const };
    if (!canChangeRevision(rev.status as RevisionStatus, 'reject')) return { ok: false as const, error: 'wrongStatus' as const };
    const [listing] = await tx.select().from(listings).where(eq(listings.id, rev.listingId));
    if (!listing) return { ok: false as const, error: 'notFound' as const };
    await tx
      .update(listingRevisions)
      .set({ status: 'draft', rejectionReason: reason, decidedAt: sql`now()` })
      .where(eq(listingRevisions.id, rev.id));
    await logAudit(tx, { actor, action: 'listing.changes.reject', entityType: 'listing', entityId: listing.id, reason, data: { revisionId: rev.id } });
    const title = (listing.primaryLocale === 'en' ? listing.titleEn : listing.titleEs) ?? '';
    await notify(tx, {
      userId: listing.hostUserId,
      kind: 'listing-changes-rejected',
      params: { title, reason },
      link: `/host/listings/${listing.id}`,
      email: true,
    });
    return { ok: true as const };
  });
}

/** Photos that count as visible for MIN_PHOTOS (approved ones). */
export async function approvedPhotoCount(tx: Tx | typeof db, listingId: string): Promise<number> {
  const [row] = await tx
    .select({ n: count() })
    .from(listingPhotos)
    .where(and(eq(listingPhotos.listingId, listingId), eq(listingPhotos.approved, true)));
  return row?.n ?? 0;
}

