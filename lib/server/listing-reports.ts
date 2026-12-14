import 'server-only';
import { and, asc, count, eq, min, sql } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import { listingPhotos, listingReports, listings, profiles } from '@/lib/server/db/generated/schema';
import { logAudit, type PanelViewer, type Viewer } from '@/lib/server/auth';
import { notify } from '@/lib/server/notifications';
import { photoVariantPath } from '@/lib/domain/photos';
import {
  canPanelPause,
  canReport,
  reportDescriptionError,
  type CanReport,
  type ReportStatus,
} from '@/lib/domain/listing-reports';
import type { ListingStatus } from '@/lib/domain/listings';

// "No coincide con las fotos" (N5 part 3c; rules in lib/domain/listing-reports.ts). The browser
// never writes listing_reports: the person reports through a Server Action after requireUser(),
// and the panel resolves after requireRole(['admin', 'soporte']).

export type ReportError = Exclude<CanReport, 'ok'> | 'notFound' | 'tooShort' | 'tooLong';

const titleOf = (r: { primaryLocale: string; titleEs: string | null; titleEn: string | null }) =>
  (r.primaryLocale === 'en' ? r.titleEn : r.titleEs) ?? r.titleEs ?? r.titleEn ?? '';

async function openReportOf(conn: Tx | typeof db, listingId: string, userId: string): Promise<boolean> {
  const [row] = await conn
    .select({ id: listingReports.id })
    .from(listingReports)
    .where(and(eq(listingReports.listingId, listingId), eq(listingReports.reporterUserId, userId), eq(listingReports.status, 'open')));
  return Boolean(row);
}

/** What the report page shows: the listing, and whether this person can report it now. */
export async function getReportTarget(viewer: Viewer, listingId: string) {
  const [row] = await db.select().from(listings).where(eq(listings.id, listingId));
  if (!row) return null;
  const [cover] = await db
    .select({ id: listingPhotos.id })
    .from(listingPhotos)
    .where(and(eq(listingPhotos.listingId, listingId), eq(listingPhotos.approved, true)))
    .orderBy(asc(listingPhotos.position))
    .limit(1);
  const state = canReport({
    isOwner: row.hostUserId === viewer.id,
    listingStatus: row.status as ListingStatus,
    hasOpenReport: await openReportOf(db, listingId, viewer.id),
  });
  // A listing that isn't public is "not found" for everyone but its Host.
  if (state === 'notPublished') return null;
  return {
    id: row.id,
    title: titleOf(row),
    coverPath: cover ? photoVariantPath(row.id, cover.id, 400) : null,
    state,
  };
}

/** "Reportar: no coincide con las fotos". */
export async function createReport(
  viewer: Viewer,
  listingId: string,
  description: string,
): Promise<{ ok: true } | { ok: false; error: ReportError }> {
  const tooShortOrLong = reportDescriptionError(description);
  if (tooShortOrLong) return { ok: false, error: tooShortOrLong };
  return db.transaction(async (tx) => {
    // Locked like every change about a listing, so a report never lands on a listing the panel is pausing.
    const [row] = await tx.select().from(listings).where(eq(listings.id, listingId)).for('share');
    if (!row) return { ok: false as const, error: 'notFound' as const };
    const state = canReport({
      isOwner: row.hostUserId === viewer.id,
      listingStatus: row.status as ListingStatus,
      hasOpenReport: await openReportOf(tx, listingId, viewer.id),
    });
    if (state === 'notPublished') return { ok: false as const, error: 'notFound' as const };
    if (state !== 'ok') return { ok: false as const, error: state };
    // The unique index (one open per person and listing) also stops two reports sent at once.
    const inserted = await tx
      .insert(listingReports)
      .values({ listingId, reporterUserId: viewer.id, description: description.trim() })
      .onConflictDoNothing()
      .returning({ id: listingReports.id });
    if (inserted.length === 0) return { ok: false as const, error: 'alreadyReported' as const };
    return { ok: true as const };
  });
}

// ── Panel ────────────────────────────────────────────────────────────────────

export interface ReportQueueItem {
  listingId: string;
  title: string;
  hostName: string | null;
  openReports: number;
  firstReportedAt: string;
}

/** Listings with open reports, the oldest report first. The caller checks the panel role. */
export async function listReportQueue(): Promise<ReportQueueItem[]> {
  const rows = await db
    .select({
      listingId: listingReports.listingId,
      openReports: count(),
      firstReportedAt: min(listingReports.createdAt),
      primaryLocale: listings.primaryLocale,
      titleEs: listings.titleEs,
      titleEn: listings.titleEn,
      hostName: profiles.displayName,
    })
    .from(listingReports)
    .innerJoin(listings, eq(listings.id, listingReports.listingId))
    .leftJoin(profiles, and(eq(profiles.userId, listings.hostUserId), eq(profiles.segment, 'host')))
    .where(eq(listingReports.status, 'open'))
    .groupBy(listingReports.listingId, listings.primaryLocale, listings.titleEs, listings.titleEn, profiles.displayName)
    .orderBy(asc(min(listingReports.createdAt)));
  return rows.map((r) => ({
    listingId: r.listingId,
    title: titleOf(r),
    hostName: r.hostName,
    openReports: r.openReports,
    firstReportedAt: r.firstReportedAt ?? '',
  }));
}

/** The reported listing with its photos and every report (open first), for the panel. */
export async function getReportedListing(listingId: string) {
  const [row] = await db
    .select({ listing: listings, hostName: profiles.displayName })
    .from(listings)
    .leftJoin(profiles, and(eq(profiles.userId, listings.hostUserId), eq(profiles.segment, 'host')))
    .where(eq(listings.id, listingId));
  if (!row) return null;
  const reporter = sql<string | null>`(
    select p.display_name from public.profiles p
    where p.user_id = "listing_reports"."reporter_user_id" and p.segment = 'client'
  )`;
  const reports = await db
    .select({
      id: listingReports.id,
      description: listingReports.description,
      status: listingReports.status,
      resolutionReason: listingReports.resolutionReason,
      createdAt: listingReports.createdAt,
      resolvedAt: listingReports.resolvedAt,
      reporterName: reporter,
    })
    .from(listingReports)
    .where(eq(listingReports.listingId, listingId))
    .orderBy(sql`${listingReports.status} = 'open' desc`, asc(listingReports.createdAt));
  const l = row.listing;
  return {
    id: l.id,
    title: titleOf(l),
    status: l.status as ListingStatus,
    panelPausedAt: l.panelPausedAt,
    panelPauseReason: l.panelPauseReason,
    hostName: row.hostName,
    reports: reports.map((r) => ({ ...r, status: r.status as ReportStatus })),
    canPause: canPanelPause({ status: l.status as ListingStatus, panelPaused: l.panelPausedAt !== null }),
  };
}

/** Closes every open report of the listing and tells each reporter, without the outcome. */
async function closeOpenReports(tx: Tx, actor: PanelViewer, listingId: string, title: string, outcome: 'dismissed' | 'paused', reason: string) {
  const closed = await tx
    .update(listingReports)
    .set({ status: outcome, resolutionReason: reason, resolvedBy: actor.id, resolvedAt: sql`now()` })
    .where(and(eq(listingReports.listingId, listingId), eq(listingReports.status, 'open')))
    .returning({ id: listingReports.id, reporter: listingReports.reporterUserId });
  for (const reporter of new Set(closed.map((c) => c.reporter))) {
    // Bell only, and the same words for both outcomes (decision of 2026-12-14).
    await notify(tx, { userId: reporter, kind: 'listing-report-reviewed', params: { title } });
  }
  return closed.map((c) => c.id);
}

export type ResolveError = 'notFound' | 'noOpenReports' | 'cannotPause';

/** "Descartar": the listing matches its photos. Closes its open reports (admin or soporte). */
export async function dismissReports(
  actor: PanelViewer,
  listingId: string,
  reason: string,
  conn: Tx | typeof db = db, // tests pass an outer transaction (audit_log is insert-only)
): Promise<{ ok: true; closed: number } | { ok: false; error: ResolveError }> {
  return conn.transaction(async (tx) => {
    const [row] = await tx.select().from(listings).where(eq(listings.id, listingId)).for('update');
    if (!row) return { ok: false as const, error: 'notFound' as const };
    const ids = await closeOpenReports(tx, actor, listingId, titleOf(row), 'dismissed', reason);
    if (ids.length === 0) return { ok: false as const, error: 'noOpenReports' as const };
    await logAudit(tx, { actor, action: 'listing.reports.dismiss', entityType: 'listing', entityId: listingId, reason, data: { reportIds: ids } });
    return { ok: true as const, closed: ids.length };
  });
}

/**
 * "Pausar la publicación": out of Explore and its public page until the panel approves the
 * Host's review. Closes every open report; the Host gets the reason (bell + email).
 */
export async function pauseReportedListing(
  actor: PanelViewer,
  listingId: string,
  reason: string,
  conn: Tx | typeof db = db,
): Promise<{ ok: true; closed: number } | { ok: false; error: ResolveError }> {
  return conn.transaction(async (tx) => {
    const [row] = await tx.select().from(listings).where(eq(listings.id, listingId)).for('update');
    if (!row) return { ok: false as const, error: 'notFound' as const };
    if (!canPanelPause({ status: row.status as ListingStatus, panelPaused: row.panelPausedAt !== null })) {
      return { ok: false as const, error: 'cannotPause' as const };
    }
    // Only in answer to reports (decision of 2026-12-14).
    const [open] = await tx
      .select({ n: count() })
      .from(listingReports)
      .where(and(eq(listingReports.listingId, listingId), eq(listingReports.status, 'open')));
    if ((open?.n ?? 0) === 0) return { ok: false as const, error: 'noOpenReports' as const };
    const title = titleOf(row);
    await tx
      .update(listings)
      .set({ status: 'paused', panelPausedAt: sql`now()`, panelPauseReason: reason })
      .where(eq(listings.id, listingId));
    const ids = await closeOpenReports(tx, actor, listingId, title, 'paused', reason);
    await logAudit(tx, {
      actor,
      action: 'listing.panel_pause',
      entityType: 'listing',
      entityId: listingId,
      reason,
      data: { from: row.status, to: 'paused', reportIds: ids },
    });
    await notify(tx, {
      userId: row.hostUserId,
      kind: 'listing-paused-by-panel',
      params: { title, reason },
      link: `/host/listings/${listingId}`,
      email: true,
    });
    return { ok: true as const, closed: ids.length };
  });
}
