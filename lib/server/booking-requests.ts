import 'server-only';
import { and, asc, desc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import { accounts, bookingRequests, conversations, listings, productionTypes, profiles } from '@/lib/server/db/generated/schema';
import type { Viewer } from '@/lib/server/auth';
import { notify } from '@/lib/server/notifications';
// quotes.ts imports markRequestsResponded from here too: both only call each other at run time.
import { createInstantQuote } from '@/lib/server/quotes';
import { busyIntervals, getWeeklyHours } from '@/lib/server/calendar';
import { deadlineScale } from '@/lib/server/deadline-scale';
import { JOB_BATCH_SIZE, type Job } from '@/lib/server/jobs/types';
import { canBook, openWindows } from '@/lib/domain/availability';
import { deadlineFrom } from '@/lib/domain/deadlines';
import { initialsFor, publicHostName } from '@/lib/domain/account-display';
import { addDays, calendarDateIn } from '@/lib/domain/time-zone';
import {
  canCloseRequest,
  canRequest,
  closedReason,
  validateRequest,
  type CanRequest,
  type ExpiredReason,
  type RequestError,
  type RequestStatus,
} from '@/lib/domain/booking-requests';

// Booking requests (N6 part 1; rules in lib/domain/booking-requests.ts; docs/solicitudes.md). The
// browser never writes booking_requests or conversations: the Client sends and withdraws, and the
// Host declines, through Server Actions after requireUser(); the expiry runs in sweep.

type Conn = Tx | typeof db;
type Locale = 'es' | 'en';

const HOUR_MS = 3_600_000;

const titleOf = (r: { primaryLocale: string; titleEs: string | null; titleEn: string | null }) =>
  (r.primaryLocale === 'en' ? r.titleEn : r.titleEs) ?? r.titleEs ?? r.titleEn ?? '';

/** Active production types, in the panel's order, with the name in the reader's language. */
export async function listProductionTypes(locale: Locale): Promise<{ key: string; name: string }[]> {
  const rows = await db
    .select({ key: productionTypes.key, nameEs: productionTypes.nameEs, nameEn: productionTypes.nameEn })
    .from(productionTypes)
    .where(eq(productionTypes.active, true))
    .orderBy(asc(productionTypes.sortOrder), asc(productionTypes.nameEs));
  return rows.map((r) => ({ key: r.key, name: locale === 'en' ? r.nameEn : r.nameEs }));
}

export type CreateRequestError = Exclude<CanRequest, 'ok'> | RequestError | 'productionType' | 'notFree';

/**
 * "Solicitar cotización": checks the listing (public, with hours, not the Client's own), the rules
 * of lib/domain/booking-requests.ts and the free hours; opens the pair's conversation if it
 * doesn't exist yet, stores the request with its 24 h deadline and tells the Host (bell + email).
 * With Reserva Inmediata (N7 7c) the request becomes an accepted quote at once (createInstantQuote)
 * and instantQuoteId says so (with the contractId of its contract, N8).
 */
export async function createBookingRequest(
  viewer: Viewer,
  input: { listingId: string; start: Date; hours: number; people: number; productionTypeKey: string },
  conn: typeof db | Tx = db, // tests pass an outer transaction to roll everything back
  now = new Date(),
): Promise<{ ok: true; id: string; conversationId: string; instantQuoteId: string | null; contractId: string | null } | { ok: false; error: CreateRequestError }> {
  return conn.transaction(async (tx) => {
    const [listing] = await tx.select().from(listings).where(eq(listings.id, input.listingId)).for('share');
    if (!listing) return { ok: false as const, error: 'notBookable' as const };
    const [host] = await tx
      .select({ verifiedAt: accounts.identityVerifiedAt, anonymizedAt: accounts.anonymizedAt })
      .from(accounts)
      .where(eq(accounts.id, listing.hostUserId));
    const hours = await getWeeklyHours(listing.id, tx);
    const bookable = listing.status === 'published' && Boolean(host?.verifiedAt) && !host?.anonymizedAt && hours.length > 0;
    const [open] = await tx
      .select({ id: bookingRequests.id })
      .from(bookingRequests)
      .where(and(eq(bookingRequests.listingId, listing.id), eq(bookingRequests.clientUserId, viewer.id), eq(bookingRequests.status, 'open')));
    const state = canRequest({ isOwner: listing.hostUserId === viewer.id, bookable, hasOpenRequest: Boolean(open) });
    if (state !== 'ok') return { ok: false as const, error: state };

    const [type] = await tx
      .select({ key: productionTypes.key })
      .from(productionTypes)
      .where(and(eq(productionTypes.key, input.productionTypeKey), eq(productionTypes.active, true)));
    if (!type) return { ok: false as const, error: 'productionType' as const };

    const invalid = validateRequest({ ...input, now, minHours: listing.minHours, capacity: listing.capacity });
    if (invalid) return { ok: false as const, error: invalid };

    // The hours must be free now (requests don't block them: the contract does, in N8).
    const range = { start: input.start, end: new Date(input.start.getTime() + input.hours * HOUR_MS) };
    const busy = await busyIntervals(listing.id, range.start, range.end, tx);
    if (!canBook(range, openWindows(hours, addDays(calendarDateIn(range.start), -1), 3), busy)) {
      return { ok: false as const, error: 'notFree' as const };
    }

    const [conversation] = await tx
      .insert(conversations)
      .values({ clientUserId: viewer.id, hostUserId: listing.hostUserId })
      .onConflictDoUpdate({ target: [conversations.clientUserId, conversations.hostUserId], set: { lastActivityAt: sql`now()` } })
      .returning({ id: conversations.id });
    // A second tab sending at the same instant hits the unique index of open requests.
    const [created] = await tx
      .insert(bookingRequests)
      .values({
        conversationId: conversation!.id,
        listingId: listing.id,
        clientUserId: viewer.id,
        hostUserId: listing.hostUserId,
        startsAt: range.start.toISOString(),
        endsAt: range.end.toISOString(),
        people: input.people,
        productionTypeKey: type.key,
        responseDueAt: deadlineFrom('requestResponse', now, deadlineScale).toISOString(),
      })
      .onConflictDoNothing()
      .returning();
    if (!created) return { ok: false as const, error: 'alreadyRequested' as const };

    // Reserva Inmediata (N7 7c): an accepted quote right away, and the Host is told about that.
    const instant = await createInstantQuote(tx, created, listing, now);
    if (instant) {
      return {
        ok: true as const,
        id: created.id,
        conversationId: conversation!.id,
        instantQuoteId: instant.quoteId,
        contractId: instant.contractId,
      };
    }

    const [client] = await tx
      .select({ name: profiles.displayName })
      .from(profiles)
      .where(and(eq(profiles.userId, viewer.id), eq(profiles.segment, 'client')));
    await notify(tx, {
      userId: listing.hostUserId,
      kind: 'booking-request-received',
      params: { title: titleOf(listing), client: publicHostName(client?.name) ?? 'none' },
      link: `/host/requests/${created.id}`,
      email: true,
    });
    return { ok: true as const, id: created.id, conversationId: conversation!.id, instantQuoteId: null, contractId: null };
  });
}

export interface RequestSummary {
  id: string;
  conversationId: string;
  status: RequestStatus;
  expiredReason: ExpiredReason | null;
  startsAt: Date;
  endsAt: Date;
  people: number;
  productionType: string;
  listingId: string;
  listingTitle: string;
  /** The other person: the Host for the Client, the Client for the Host ("First L."). */
  otherName: string | null;
  responseDueAt: Date;
  respondedAt: Date | null;
  createdAt: Date;
  /** Can still be declined (Host) or withdrawn (Client). */
  canClose: boolean;
}

async function listRequests(viewer: Viewer, side: 'client' | 'host', locale: Locale, now: Date, conversationId?: string): Promise<RequestSummary[]> {
  const mine = side === 'client' ? bookingRequests.clientUserId : bookingRequests.hostUserId;
  const other = side === 'client' ? bookingRequests.hostUserId : bookingRequests.clientUserId;
  const rows = await db
    .select({
      r: bookingRequests,
      primaryLocale: listings.primaryLocale,
      titleEs: listings.titleEs,
      titleEn: listings.titleEn,
      typeEs: productionTypes.nameEs,
      typeEn: productionTypes.nameEn,
      otherName: profiles.displayName,
    })
    .from(bookingRequests)
    .innerJoin(listings, eq(listings.id, bookingRequests.listingId))
    .innerJoin(productionTypes, eq(productionTypes.key, bookingRequests.productionTypeKey))
    .leftJoin(profiles, and(eq(profiles.userId, other), eq(profiles.segment, side === 'client' ? 'host' : 'client')))
    .where(and(eq(mine, viewer.id), conversationId ? eq(bookingRequests.conversationId, conversationId) : undefined))
    // Open ones first (the oldest deadline first), then the rest, newest first.
    .orderBy(sql`(${bookingRequests.status} = 'open') desc`, sql`case when ${bookingRequests.status} = 'open' then ${bookingRequests.responseDueAt} end asc`, desc(bookingRequests.createdAt))
    .limit(100);
  return rows.map((row) => toSummary(row, locale, now));
}

function toSummary(
  row: { r: typeof bookingRequests.$inferSelect; primaryLocale: string; titleEs: string | null; titleEn: string | null; typeEs: string; typeEn: string; otherName: string | null },
  locale: Locale,
  now: Date,
): RequestSummary {
  const { r } = row;
  const respondedAt = r.respondedAt ? new Date(r.respondedAt) : null;
  const responseDueAt = new Date(r.responseDueAt);
  const status = r.status as RequestStatus;
  return {
    id: r.id,
    conversationId: r.conversationId,
    status,
    expiredReason: (r.expiredReason as ExpiredReason | null) ?? null,
    startsAt: new Date(r.startsAt),
    endsAt: new Date(r.endsAt),
    people: r.people,
    productionType: locale === 'en' ? row.typeEn : row.typeEs,
    listingId: r.listingId,
    listingTitle: titleOf(row),
    otherName: publicHostName(row.otherName),
    responseDueAt,
    respondedAt,
    createdAt: new Date(r.createdAt),
    canClose: canCloseRequest({ status, respondedAt, responseDueAt, now }),
  };
}

/** "Mis solicitudes" of the Client. */
export function listClientRequests(viewer: Viewer, locale: Locale, now = new Date()): Promise<RequestSummary[]> {
  return listRequests(viewer, 'client', locale, now);
}

/** "Solicitudes" of the Host: the open ones first, by deadline. */
export function listHostRequests(viewer: Viewer, locale: Locale, now = new Date()): Promise<RequestSummary[]> {
  return listRequests(viewer, 'host', locale, now);
}

/** The requests of one conversation, as cards in the chat (the viewer on the given side). */
export function listConversationRequests(viewer: Viewer, side: 'client' | 'host', conversationId: string, locale: Locale, now = new Date()): Promise<RequestSummary[]> {
  return listRequests(viewer, side, locale, now, conversationId);
}

/**
 * Any Host action in the conversation within the 24 h counts as a response (decision of
 * 2026-12-15): marks the open requests of the conversation still waiting, inside the caller's
 * transaction. Returns how many it marked.
 */
export async function markRequestsResponded(tx: Tx, conversationId: string, now: Date): Promise<number> {
  const at = now.toISOString();
  const marked = await tx
    .update(bookingRequests)
    .set({ respondedAt: at })
    .where(
      and(
        eq(bookingRequests.conversationId, conversationId),
        eq(bookingRequests.status, 'open'),
        isNull(bookingRequests.respondedAt),
        sql`${bookingRequests.responseDueAt} > ${at}::timestamptz`,
      ),
    )
    .returning({ id: bookingRequests.id });
  return marked.length;
}

/** Open requests still waiting for the Host's answer (menu badge). */
export async function countHostPendingRequests(viewer: Viewer, now = new Date()): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(bookingRequests)
    .where(
      and(
        eq(bookingRequests.hostUserId, viewer.id),
        eq(bookingRequests.status, 'open'),
        isNull(bookingRequests.respondedAt),
        sql`${bookingRequests.responseDueAt} > ${now.toISOString()}::timestamptz`,
      ),
    );
  return row?.n ?? 0;
}

export interface ClientCard {
  name: string | null;
  initials: string;
  bio: string | null;
  identityVerified: boolean;
  memberSince: Date;
}

/**
 * One request for its Host, with the Client's profile (alcance 106: the Host sees it on receiving
 * the request). Null when it doesn't exist or belongs to another Host.
 */
export async function getHostRequest(viewer: Viewer, id: string, locale: Locale, now = new Date()): Promise<{ request: RequestSummary; client: ClientCard } | null> {
  const [row] = await db
    .select({
      r: bookingRequests,
      primaryLocale: listings.primaryLocale,
      titleEs: listings.titleEs,
      titleEn: listings.titleEn,
      typeEs: productionTypes.nameEs,
      typeEn: productionTypes.nameEn,
      otherName: profiles.displayName,
      bio: profiles.bio,
      verifiedAt: accounts.identityVerifiedAt,
      memberSince: accounts.createdAt,
    })
    .from(bookingRequests)
    .innerJoin(listings, eq(listings.id, bookingRequests.listingId))
    .innerJoin(productionTypes, eq(productionTypes.key, bookingRequests.productionTypeKey))
    .innerJoin(accounts, eq(accounts.id, bookingRequests.clientUserId))
    .leftJoin(profiles, and(eq(profiles.userId, bookingRequests.clientUserId), eq(profiles.segment, 'client')))
    .where(and(eq(bookingRequests.id, id), eq(bookingRequests.hostUserId, viewer.id)));
  if (!row) return null;
  const request = toSummary(row, locale, now);
  return {
    request,
    client: {
      name: request.otherName,
      initials: initialsFor(row.otherName),
      bio: row.bio?.trim() || null,
      identityVerified: Boolean(row.verifiedAt),
      memberSince: new Date(row.memberSince),
    },
  };
}

export type CloseRequestError = 'notFound' | 'closed';

async function closeRequest(
  viewer: Viewer,
  id: string,
  side: 'host' | 'client',
  conn: typeof db | Tx,
  now: Date,
): Promise<{ ok: true } | { ok: false; error: CloseRequestError }> {
  return conn.transaction(async (tx) => {
    const [r] = await tx.select().from(bookingRequests).where(eq(bookingRequests.id, id)).for('update');
    const owner = side === 'host' ? r?.hostUserId : r?.clientUserId;
    if (!r || owner !== viewer.id) return { ok: false as const, error: 'notFound' as const };
    const respondedAt = r.respondedAt ? new Date(r.respondedAt) : null;
    if (!canCloseRequest({ status: r.status as RequestStatus, respondedAt, responseDueAt: new Date(r.responseDueAt), now })) {
      return { ok: false as const, error: 'closed' as const };
    }
    const at = now.toISOString();
    await tx
      .update(bookingRequests)
      .set(
        side === 'host'
          ? { status: 'declined', closedAt: at, respondedAt: r.respondedAt ?? at } // declining is a response
          : { status: 'withdrawn', closedAt: at },
      )
      .where(and(eq(bookingRequests.id, id), eq(bookingRequests.status, 'open')));
    await tx.update(conversations).set({ lastActivityAt: sql`now()` }).where(eq(conversations.id, r.conversationId));

    const [listing] = await tx
      .select({ primaryLocale: listings.primaryLocale, titleEs: listings.titleEs, titleEn: listings.titleEn })
      .from(listings)
      .where(eq(listings.id, r.listingId));
    const title = listing ? titleOf(listing) : '';
    if (side === 'host') {
      await notify(tx, { userId: r.clientUserId, kind: 'booking-request-declined', params: { title }, link: '/account/requests', email: true });
    } else {
      await notify(tx, { userId: r.hostUserId, kind: 'booking-request-withdrawn', params: { title }, link: `/host/requests/${id}` });
    }
    return { ok: true as const };
  });
}

/** The Host declines an open request (it counts as a response). */
export function declineRequest(viewer: Viewer, id: string, conn: typeof db | Tx = db, now = new Date()) {
  return closeRequest(viewer, id, 'host', conn, now);
}

/** The Client withdraws an open request. */
export function withdrawRequest(viewer: Viewer, id: string, conn: typeof db | Tx = db, now = new Date()) {
  return closeRequest(viewer, id, 'client', conn, now);
}

/**
 * Sweep: expires open requests unanswered at their deadline (no_response: the Client gets a bell
 * and an email, the Host a bell) and open ones whose date arrived (date_passed, no notice: they
 * were answered and the conversation goes on). One bounded batch with FOR UPDATE SKIP LOCKED; the
 * UPDATE repeats the state condition, so two runs never expire a request twice.
 */
export async function expireBookingRequests(now = new Date(), conn: Conn = db): Promise<number> {
  const at = now.toISOString();
  return conn.transaction(async (tx) => {
    const due = await tx
      .select({
        id: bookingRequests.id,
        clientUserId: bookingRequests.clientUserId,
        hostUserId: bookingRequests.hostUserId,
        listingId: bookingRequests.listingId,
        respondedAt: bookingRequests.respondedAt,
        responseDueAt: bookingRequests.responseDueAt,
        startsAt: bookingRequests.startsAt,
      })
      .from(bookingRequests)
      .where(
        and(
          eq(bookingRequests.status, 'open'),
          or(
            and(isNull(bookingRequests.respondedAt), lte(bookingRequests.responseDueAt, at)),
            lte(bookingRequests.startsAt, at),
          ),
        ),
      )
      .orderBy(asc(bookingRequests.responseDueAt))
      .limit(JOB_BATCH_SIZE)
      .for('update', { skipLocked: true });
    if (due.length === 0) return 0;

    const titles = new Map(
      (
        await tx
          .select({ id: listings.id, primaryLocale: listings.primaryLocale, titleEs: listings.titleEs, titleEn: listings.titleEn })
          .from(listings)
          .where(inArray(listings.id, [...new Set(due.map((d) => d.listingId))]))
      ).map((l) => [l.id, titleOf(l)]),
    );

    let expired = 0;
    for (const r of due) {
      const reason = closedReason({
        respondedAt: r.respondedAt ? new Date(r.respondedAt) : null,
        responseDueAt: new Date(r.responseDueAt),
        startsAt: new Date(r.startsAt),
        now,
      });
      if (!reason) continue;
      const [updated] = await tx
        .update(bookingRequests)
        .set({ status: 'expired', expiredReason: reason, closedAt: at })
        .where(and(eq(bookingRequests.id, r.id), eq(bookingRequests.status, 'open')))
        .returning({ id: bookingRequests.id });
      if (!updated) continue;
      expired++;
      if (reason === 'no_response') {
        const title = titles.get(r.listingId) ?? '';
        await notify(tx, { userId: r.clientUserId, kind: 'booking-request-expired', params: { title }, link: '/account/requests', email: true });
        await notify(tx, { userId: r.hostUserId, kind: 'booking-request-missed', params: { title }, link: `/host/requests/${r.id}` });
      }
    }
    return expired;
  });
}

export const expireBookingRequestsJob: Job = {
  name: 'expire-booking-requests',
  run: () => expireBookingRequests(),
};
