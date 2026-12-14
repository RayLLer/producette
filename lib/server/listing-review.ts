import 'server-only';
import { and, asc, count, eq, isNotNull, max, sql } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import {
  accounts,
  hostStripeAccounts,
  listingFeatureLinks,
  listingLocations,
  listingPhotos,
  listingServiceZones,
  listingWeeklyHours,
  listings,
  profiles,
} from '@/lib/server/db/generated/schema';
import { logAudit, type PanelViewer, type Viewer } from '@/lib/server/auth';
import { notify } from '@/lib/server/notifications';
import { getCurrentFeeSettings } from '@/lib/server/site';
import { rankListings } from '@/lib/server/ranking';
import { feePercents } from '@/lib/domain/account-display';
import { canHostResume } from '@/lib/domain/listing-reports';
import {
  canChangeStatus,
  founderNumberFor,
  missingForReview,
  needsOwnershipDeclaration,
  nextStatus,
  type ListingAction,
  type ListingStatus,
  type MissingItem,
} from '@/lib/domain/listings';

// Review of listings (N3, part 4a; docs/publicaciones.md → Revisión). Every change of status is
// one transaction with the listing row locked, and checks the transition with canChangeStatus.

export type ReviewError = 'notFound' | 'wrongStatus' | 'incomplete' | 'ownershipRequired' | 'pausedByPanel';

/** The Host's side of "what is missing": identity and payout account (shared by page and submit). */
export async function hostReadiness(userId: string, conn: Tx | typeof db = db) {
  const [[account], [payouts]] = await Promise.all([
    conn.select({ verifiedAt: accounts.identityVerifiedAt }).from(accounts).where(eq(accounts.id, userId)),
    conn.select({ id: hostStripeAccounts.stripeAccountId }).from(hostStripeAccounts).where(eq(hostStripeAccounts.userId, userId)),
  ]);
  return { identityVerified: Boolean(account?.verifiedAt), hasPayoutAccount: Boolean(payouts) };
}

/** Recomputes what is missing from the stored rows (never from what the browser says). */
async function missingFor(tx: Tx, id: string, row: typeof listings.$inferSelect): Promise<MissingItem[]> {
  const [[location], [zones], [photos], [hours], readiness] = await Promise.all([
    tx.select({ id: listingLocations.listingId }).from(listingLocations).where(eq(listingLocations.listingId, id)),
    tx.select({ n: count() }).from(listingServiceZones).where(eq(listingServiceZones.listingId, id)),
    tx.select({ n: count() }).from(listingPhotos).where(eq(listingPhotos.listingId, id)),
    tx.select({ n: count() }).from(listingWeeklyHours).where(eq(listingWeeklyHours.listingId, id)),
    hostReadiness(row.hostUserId, tx),
  ]);
  return missingForReview({
    kind: row.kind as 'location' | 'service',
    primaryLocale: row.primaryLocale === 'en' ? 'en' : 'es',
    titleEs: row.titleEs,
    titleEn: row.titleEn,
    descriptionEs: row.descriptionEs,
    descriptionEn: row.descriptionEn,
    hourlyPriceCents: row.hourlyPriceCents,
    minHours: row.minHours,
    capacity: row.capacity,
    zoneKey: row.zoneKey,
    hasExactLocation: Boolean(location),
    serviceZoneCount: zones?.n ?? 0,
    coversAllMiami: row.coversAllMiami,
    photoCount: photos?.n ?? 0,
    hasWeeklyHours: (hours?.n ?? 0) > 0,
    ...readiness,
  });
}

async function lockListing(tx: Tx, id: string) {
  const [row] = await tx.select().from(listings).where(eq(listings.id, id)).for('update');
  return row ?? null;
}

/** "Enviar a revisión" (Host). Locations sign the ownership/authorization declaration here. */
export async function submitListing(
  viewer: Viewer,
  id: string,
  input: { ownershipDeclared: boolean },
): Promise<{ ok: true } | { ok: false; error: ReviewError; missing?: MissingItem[] }> {
  return db.transaction(async (tx) => {
    const row = await lockListing(tx, id);
    if (!row || row.hostUserId !== viewer.id) return { ok: false as const, error: 'notFound' as const };
    if (!canChangeStatus(row.status as ListingStatus, 'submit')) return { ok: false as const, error: 'wrongStatus' as const };
    const missing = await missingFor(tx, id, row);
    if (missing.length > 0) return { ok: false as const, error: 'incomplete' as const, missing };
    const declaration = needsOwnershipDeclaration(row.kind as 'location' | 'service');
    if (declaration && !input.ownershipDeclared) return { ok: false as const, error: 'ownershipRequired' as const };

    await tx
      .update(listings)
      .set({
        status: nextStatus('submit'),
        submittedAt: sql`now()`,
        rejectionReason: null,
        ...(declaration ? { ownershipDeclaredAt: sql`now()` } : {}),
      })
      .where(eq(listings.id, id));
    return { ok: true as const };
  });
}

/**
 * Pause or resume (Host, no review: decision of 2026-12-13). A listing paused by the panel can't
 * be resumed here: it comes back when the panel approves its review (N5 3c, 2026-12-14).
 */
export async function setListingPaused(
  viewer: Viewer,
  id: string,
  action: Extract<ListingAction, 'pause' | 'resume'>,
): Promise<{ ok: true } | { ok: false; error: ReviewError }> {
  return db.transaction(async (tx) => {
    const row = await lockListing(tx, id);
    if (!row || row.hostUserId !== viewer.id) return { ok: false as const, error: 'notFound' as const };
    if (action === 'resume' && !canHostResume({ status: row.status as ListingStatus, panelPaused: row.panelPausedAt !== null })) {
      return { ok: false as const, error: row.panelPausedAt !== null ? ('pausedByPanel' as const) : ('wrongStatus' as const) };
    }
    if (!canChangeStatus(row.status as ListingStatus, action)) return { ok: false as const, error: 'wrongStatus' as const };
    await tx.update(listings).set({ status: nextStatus(action) }).where(eq(listings.id, id));
    return { ok: true as const };
  });
}

// ── Panel ────────────────────────────────────────────────────────────────────

export interface QueueItem {
  id: string;
  kind: 'location' | 'service';
  typeKey: string;
  title: string;
  hostName: string | null;
  submittedAt: string | null;
}

/** Review queue, oldest first. The caller checks the panel role. */
export async function listReviewQueue(): Promise<QueueItem[]> {
  const rows = await db
    .select({
      id: listings.id,
      kind: listings.kind,
      typeKey: listings.typeKey,
      primaryLocale: listings.primaryLocale,
      titleEs: listings.titleEs,
      titleEn: listings.titleEn,
      submittedAt: listings.submittedAt,
      hostName: profiles.displayName,
    })
    .from(listings)
    .leftJoin(profiles, and(eq(profiles.userId, listings.hostUserId), eq(profiles.segment, 'host')))
    .where(eq(listings.status, 'in_review'))
    .orderBy(asc(listings.submittedAt));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind as 'location' | 'service',
    typeKey: r.typeKey,
    title: (r.primaryLocale === 'en' ? r.titleEn : r.titleEs) ?? '',
    hostName: r.hostName,
    submittedAt: r.submittedAt,
  }));
}

/** Everything the reviewer needs to decide, exact address included (the panel may verify it). */
export async function getListingForReview(id: string) {
  const [row] = await db
    .select({
      listing: listings,
      hostName: profiles.displayName,
      founderNumber: profiles.founderNumber,
      identityVerifiedAt: accounts.identityVerifiedAt,
    })
    .from(listings)
    .leftJoin(profiles, and(eq(profiles.userId, listings.hostUserId), eq(profiles.segment, 'host')))
    .leftJoin(accounts, eq(accounts.id, listings.hostUserId))
    .where(eq(listings.id, id));
  if (!row) return null;
  const [[location], zones, features] = await Promise.all([
    db.select({ address: listingLocations.address, lat: listingLocations.lat, lng: listingLocations.lng }).from(listingLocations).where(eq(listingLocations.listingId, id)),
    db.select({ key: listingServiceZones.zoneKey }).from(listingServiceZones).where(eq(listingServiceZones.listingId, id)),
    db.select({ key: listingFeatureLinks.featureKey }).from(listingFeatureLinks).where(eq(listingFeatureLinks.listingId, id)),
  ]);
  return {
    ...row.listing,
    hostName: row.hostName,
    founderNumber: row.founderNumber,
    identityVerified: row.identityVerifiedAt !== null,
    location: location ?? null,
    serviceZones: zones.map((z) => z.key),
    featureKeys: features.map((f) => f.key),
  };
}

/**
 * Approve (admin or soporte, with a reason in audit_log). On the Host's first approval, if there
 * are founder places left, the Host gets the next founder number (decision of 2026-12-01). The
 * founder count is taken under an advisory lock so two approvals never give the same number.
 */
export async function approveListing(
  actor: PanelViewer,
  id: string,
  reason: string,
  conn: Tx | typeof db = db, // tests pass an outer transaction (audit_log is insert-only)
): Promise<{ ok: true; founderNumber: number | null } | { ok: false; error: ReviewError }> {
  return conn.transaction(async (tx) => {
    const row = await lockListing(tx, id);
    if (!row) return { ok: false as const, error: 'notFound' as const };
    if (!canChangeStatus(row.status as ListingStatus, 'approve')) return { ok: false as const, error: 'wrongStatus' as const };

    await tx
      .update(listings)
      .set({ status: nextStatus('approve'), rejectionReason: null, publishedAt: row.publishedAt ?? sql`now()` })
      .where(eq(listings.id, id));
    // Ranked now so the new-listing bonus shows from day one; the nightly job keeps it fresh.
    await rankListings([id], tx);

    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('founder_number'))`);
    const [[host], [founders]] = await Promise.all([
      tx
        .select({ id: profiles.id, founderNumber: profiles.founderNumber })
        .from(profiles)
        .where(and(eq(profiles.userId, row.hostUserId), eq(profiles.segment, 'host')))
        .for('update'),
      tx.select({ n: count(), highest: max(profiles.founderNumber) }).from(profiles).where(isNotNull(profiles.founderNumber)),
    ]);
    const founderNumber = host
      ? founderNumberFor({ current: host.founderNumber, assigned: founders?.n ?? 0, highest: founders?.highest ?? null })
      : null;
    if (host && founderNumber !== null) {
      await tx.update(profiles).set({ founderNumber }).where(eq(profiles.id, host.id));
    }

    await logAudit(tx, {
      actor,
      action: 'listing.approve',
      entityType: 'listing',
      entityId: id,
      reason,
      data: { from: row.status, to: 'published', founderNumber },
    });
    const title = (row.primaryLocale === 'en' ? row.titleEn : row.titleEs) ?? '';
    await notify(tx, { userId: row.hostUserId, kind: 'listing-approved', params: { title }, link: `/host/listings/${id}`, email: true });
    if (founderNumber !== null) {
      const { founderFee } = feePercents(await getCurrentFeeSettings());
      await notify(tx, { userId: row.hostUserId, kind: 'host-founder', params: { number: founderNumber, founderFee }, link: '/host', email: true });
    }
    return { ok: true as const, founderNumber };
  });
}

/** Reject (admin or soporte). The reason goes to audit_log and is shown to the Host. */
export async function rejectListing(
  actor: PanelViewer,
  id: string,
  reason: string,
  conn: Tx | typeof db = db,
): Promise<{ ok: true } | { ok: false; error: ReviewError }> {
  return conn.transaction(async (tx) => {
    const row = await lockListing(tx, id);
    if (!row) return { ok: false as const, error: 'notFound' as const };
    if (!canChangeStatus(row.status as ListingStatus, 'reject')) return { ok: false as const, error: 'wrongStatus' as const };
    await tx.update(listings).set({ status: nextStatus('reject'), rejectionReason: reason }).where(eq(listings.id, id));
    await logAudit(tx, { actor, action: 'listing.reject', entityType: 'listing', entityId: id, reason, data: { from: row.status, to: 'rejected' } });
    const title = (row.primaryLocale === 'en' ? row.titleEn : row.titleEs) ?? '';
    await notify(tx, {
      userId: row.hostUserId,
      kind: 'listing-rejected',
      params: { title, reason },
      link: `/host/listings/${id}`,
      email: true,
    });
    return { ok: true as const };
  });
}
