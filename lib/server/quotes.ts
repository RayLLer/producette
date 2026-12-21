import 'server-only';
import { and, asc, eq, inArray, lte, ne, sql } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import {
  accounts,
  bookingRequests,
  conversations,
  feeSettings,
  hostStripeAccounts,
  listings,
  messages,
  productionTypes,
  profiles,
  quoteLines,
  quotes,
} from '@/lib/server/db/generated/schema';
import type { Viewer } from '@/lib/server/auth';
import { notify } from '@/lib/server/notifications';
import { busyIntervals, getWeeklyHours } from '@/lib/server/calendar';
import { deadlineScale } from '@/lib/server/deadline-scale';
import { markRequestsResponded } from '@/lib/server/booking-requests';
import { JOB_BATCH_SIZE, type Job } from '@/lib/server/jobs/types';
import { canBook, openWindows } from '@/lib/domain/availability';
import { canCloseRequest, type RequestStatus } from '@/lib/domain/booking-requests';
import { quoteValidUntil } from '@/lib/domain/deadlines';
import { calculateFees, DEFAULT_FEE_SETTINGS, type FeeSettings } from '@/lib/domain/fees';
import { publicHostName } from '@/lib/domain/account-display';
import { addDays, calendarDateIn } from '@/lib/domain/time-zone';
import {
  isActive,
  lineAmount,
  linesTotal,
  quoteError,
  quoteTimeError,
  quotesToWithdraw,
  transition,
  type LineKind,
  type QuoteError,
  type QuoteKind,
  type QuoteLine,
  type QuoteStatus,
  type QuoteTimeError,
} from '@/lib/domain/quotes';

// Quotes (N7 part 7a; rules in lib/domain/quotes.ts; docs/cotizaciones.md). Only the server writes
// quotes, quote_lines and their card in the chat, inside one transaction. The Host decides the
// price of the Host's own offer (the lines); the server never trusts a total from the browser: it adds
// the lines and computes the 5% and the commission with lib/domain/fees.ts and the rates in force,
// which stay frozen on the row.

type Conn = Tx | typeof db;
type Locale = 'es' | 'en';
type Side = 'client' | 'host';

const HOUR_MS = 3_600_000;

const titleOf = (r: { primaryLocale: string; titleEs: string | null; titleEn: string | null }) =>
  (r.primaryLocale === 'en' ? r.titleEn : r.titleEs) ?? r.titleEs ?? r.titleEn ?? '';

const conversationPath = (side: Side, id: string) => (side === 'client' ? `/account/messages/${id}` : `/host/messages/${id}`);

// ── Readiness ────────────────────────────────────────────────────────────────

export type QuoteReadiness = 'ok' | 'notVerified' | 'payoutsNotReady';

/**
 * A Host sends a quote only with their identity verified and a Stripe account that can receive
 * transfers right now (alcance 58 and decision of 2026-12-13), so no Client ever pays a Host who
 * can't be paid.
 */
export async function hostQuoteReadiness(hostId: string, conn: Conn = db): Promise<QuoteReadiness> {
  const [row] = await conn
    .select({ verifiedAt: accounts.identityVerifiedAt, transfers: hostStripeAccounts.transfersStatus })
    .from(accounts)
    .leftJoin(hostStripeAccounts, eq(hostStripeAccounts.userId, accounts.id))
    .where(eq(accounts.id, hostId));
  if (!row?.verifiedAt) return 'notVerified';
  if (row.transfers !== 'active') return 'payoutsNotReady';
  return 'ok';
}

// ── Rates ────────────────────────────────────────────────────────────────────

/** Rates in force, the Host's own rate and whether the Client came from this Host's link. */
async function feeInputs(conn: Conn, hostId: string, clientId: string) {
  const [settings] = await conn
    .select({
      providerBps: feeSettings.providerBps,
      clientBps: feeSettings.clientBps,
      founderBps: feeSettings.founderBps,
      referralBps: feeSettings.referralBps,
    })
    .from(feeSettings)
    .where(lte(feeSettings.effectiveFrom, sql`now()`))
    .orderBy(sql`${feeSettings.effectiveFrom} desc`)
    .limit(1);
  const [host] = await conn
    .select({ founderNumber: profiles.founderNumber, hostFeeBps: profiles.hostFeeBps })
    .from(profiles)
    .where(and(eq(profiles.userId, hostId), eq(profiles.segment, 'host')));
  const [client] = await conn.select({ referredBy: accounts.referredByHostId }).from(accounts).where(eq(accounts.id, clientId));
  return {
    settings: (settings ?? DEFAULT_FEE_SETTINGS) as FeeSettings,
    hostIsFounder: host?.founderNumber != null,
    hostFeeBps: host?.hostFeeBps ?? null,
    clientReferredByThisHost: client?.referredBy === hostId,
  };
}

/** The Host's rate with this Client, for the preview in the form (the server recomputes on send). */
export async function hostRatesWith(viewer: Viewer, clientId: string): Promise<{ clientBps: number; platformBps: number }> {
  const inputs = await feeInputs(db, viewer.id, clientId);
  const fees = calculateFees({ priceInCents: 0, ...inputs });
  return { clientBps: fees.appliedClientBps, platformBps: fees.appliedPlatformBps };
}

// ── Form ─────────────────────────────────────────────────────────────────────

export interface QuoteFormListing {
  id: string;
  title: string;
  hourlyPriceCents: number;
  dailyPriceCents: number | null;
  overtimeHourlyCents: number | null;
  cleaningFeeCents: number | null;
}

export interface QuoteFormContext {
  conversationId: string;
  clientId: string;
  clientName: string | null;
  readiness: QuoteReadiness;
  rates: { clientBps: number; platformBps: number };
  /** Answering a request: its listing, hours, people and production type are fixed. */
  request: { id: string; listingId: string; startsAt: Date; endsAt: Date; people: number; productionType: string } | null;
  /** From the chat: the Host's published listings to choose from. */
  listings: QuoteFormListing[];
}

/**
 * What the form needs, after checking the viewer is the Host of that conversation (and, with a
 * request, that it is still open). Null when it isn't the viewer's.
 */
export async function quoteFormContext(viewer: Viewer, from: { requestId: string } | { conversationId: string }, locale: Locale, now = new Date()): Promise<QuoteFormContext | null> {
  let conversationId: string;
  let request: QuoteFormContext['request'] = null;
  if ('requestId' in from) {
    const [r] = await db
      .select({ r: bookingRequests, typeEs: productionTypes.nameEs, typeEn: productionTypes.nameEn })
      .from(bookingRequests)
      .innerJoin(productionTypes, eq(productionTypes.key, bookingRequests.productionTypeKey))
      .where(and(eq(bookingRequests.id, from.requestId), eq(bookingRequests.hostUserId, viewer.id)));
    if (!r || !canCloseRequest({ status: r.r.status as RequestStatus, respondedAt: r.r.respondedAt ? new Date(r.r.respondedAt) : null, responseDueAt: new Date(r.r.responseDueAt), now })) {
      return null;
    }
    conversationId = r.r.conversationId;
    request = {
      id: r.r.id,
      listingId: r.r.listingId,
      startsAt: new Date(r.r.startsAt),
      endsAt: new Date(r.r.endsAt),
      people: r.r.people,
      productionType: locale === 'en' ? r.typeEn : r.typeEs,
    };
  } else {
    conversationId = from.conversationId;
  }
  const [c] = await db
    .select({ id: conversations.id, clientId: conversations.clientUserId, clientName: profiles.displayName })
    .from(conversations)
    .leftJoin(profiles, and(eq(profiles.userId, conversations.clientUserId), eq(profiles.segment, 'client')))
    .where(and(eq(conversations.id, conversationId), eq(conversations.hostUserId, viewer.id)));
  if (!c) return null;

  const rows = await db
    .select({
      id: listings.id,
      primaryLocale: listings.primaryLocale,
      titleEs: listings.titleEs,
      titleEn: listings.titleEn,
      hourlyPriceCents: listings.hourlyPriceCents,
      dailyPriceCents: listings.dailyPriceCents,
      overtimeHourlyCents: listings.overtimeHourlyCents,
      cleaningFeeCents: listings.cleaningFeeCents,
    })
    .from(listings)
    .where(
      and(
        eq(listings.hostUserId, viewer.id),
        eq(listings.status, 'published'),
        request ? eq(listings.id, request.listingId) : undefined,
      ),
    )
    .orderBy(asc(listings.createdAt));
  return {
    conversationId: c.id,
    clientId: c.clientId,
    clientName: publicHostName(c.clientName),
    readiness: await hostQuoteReadiness(viewer.id),
    rates: await hostRatesWith(viewer, c.clientId),
    request,
    listings: rows
      .filter((l) => l.hourlyPriceCents)
      .map((l) => ({
        id: l.id,
        title: titleOf(l),
        hourlyPriceCents: l.hourlyPriceCents!,
        dailyPriceCents: l.dailyPriceCents,
        overtimeHourlyCents: l.overtimeHourlyCents,
        cleaningFeeCents: l.cleaningFeeCents,
      })),
  };
}

// ── Send ─────────────────────────────────────────────────────────────────────

export interface SendQuoteInput {
  conversationId: string;
  /** Answering a request: listing, start, hours, people and type come from it, not from here. */
  requestId: string | null;
  listingId: string;
  start: Date;
  hours: number;
  title: string;
  lines: QuoteLine[];
  clause: string;
  validityDays: number;
}

export type SendQuoteError =
  | 'notFound'
  | 'notVerified'
  | 'payoutsNotReady'
  | 'unavailable'
  | 'listingUnavailable'
  | 'requestClosed'
  | 'notFree'
  | QuoteError
  | QuoteTimeError;

/**
 * The Host sends a quote. In one transaction, with the conversation locked: the checks, the quote
 * and its lines with the fees frozen, the overlapping active quotes withdrawn, the request (if
 * any) marked as quoted, the open requests counted as answered, the card in the chat, the message
 * counter back to 0 (alcance: a quote reopens the chat) and the notice to the Client.
 */
export async function sendQuote(
  viewer: Viewer,
  input: SendQuoteInput,
  conn: Conn = db, // tests pass an outer transaction to roll everything back
  now = new Date(),
): Promise<{ ok: true; id: string } | { ok: false; error: SendQuoteError }> {
  const written = quoteError({ title: input.title, lines: input.lines, clause: input.clause });
  if (written) return { ok: false, error: written };

  return conn.transaction(async (tx) => {
    const [c] = await tx.select().from(conversations).where(eq(conversations.id, input.conversationId)).for('update');
    if (!c || c.hostUserId !== viewer.id) return { ok: false as const, error: 'notFound' as const };
    const readiness = await hostQuoteReadiness(viewer.id, tx);
    if (readiness !== 'ok') return { ok: false as const, error: readiness };
    const [client] = await tx.select({ anonymizedAt: accounts.anonymizedAt }).from(accounts).where(eq(accounts.id, c.clientUserId));
    if (!client || client.anonymizedAt) return { ok: false as const, error: 'unavailable' as const };

    // Answering a request: its own listing and hours, while it is still open.
    let slot = { listingId: input.listingId, start: input.start, hours: input.hours };
    let request: typeof bookingRequests.$inferSelect | undefined;
    if (input.requestId) {
      [request] = await tx.select().from(bookingRequests).where(eq(bookingRequests.id, input.requestId)).for('update');
      if (!request || request.conversationId !== c.id) return { ok: false as const, error: 'notFound' as const };
      const open = canCloseRequest({
        status: request.status as RequestStatus,
        respondedAt: request.respondedAt ? new Date(request.respondedAt) : null,
        responseDueAt: new Date(request.responseDueAt),
        now,
      });
      if (!open) return { ok: false as const, error: 'requestClosed' as const };
      const start = new Date(request.startsAt);
      slot = { listingId: request.listingId, start, hours: Math.round((new Date(request.endsAt).getTime() - start.getTime()) / HOUR_MS) };
    }

    const [listing] = await tx.select().from(listings).where(eq(listings.id, slot.listingId)).for('share');
    if (!listing || listing.hostUserId !== viewer.id) return { ok: false as const, error: 'notFound' as const };
    if (listing.status !== 'published') return { ok: false as const, error: 'listingUnavailable' as const };

    const timeError = quoteTimeError({ start: slot.start, hours: slot.hours, now, fromRequest: Boolean(request) });
    if (timeError) return { ok: false as const, error: timeError };
    const range = { start: slot.start, end: new Date(slot.start.getTime() + slot.hours * HOUR_MS) };
    const weekly = await getWeeklyHours(listing.id, tx);
    const busy = await busyIntervals(listing.id, range.start, range.end, tx);
    if (!canBook(range, openWindows(weekly, addDays(calendarDateIn(range.start), -1), 3), busy)) {
      return { ok: false as const, error: 'notFree' as const };
    }
    const validUntil = quoteValidUntil(now, range.start, deadlineScale, input.validityDays);
    if (validUntil.getTime() <= now.getTime()) return { ok: false as const, error: 'tooSoon' as const };

    const fees = calculateFees({ priceInCents: linesTotal(input.lines), ...(await feeInputs(tx, viewer.id, c.clientUserId)) });

    // Active quotes of this conversation for the same listing and overlapping hours are replaced.
    const active = await tx
      .select({ id: quotes.id, listingId: quotes.listingId, startsAt: quotes.startsAt, endsAt: quotes.endsAt })
      .from(quotes)
      .where(and(eq(quotes.conversationId, c.id), inArray(quotes.status, ['sent', 'viewed'])))
      .for('update');
    const replaced = quotesToWithdraw(
      { listingId: listing.id, ...range },
      active.map((q) => ({ id: q.id, listingId: q.listingId, start: new Date(q.startsAt), end: new Date(q.endsAt) })),
    );
    if (replaced.length) {
      await tx
        .update(quotes)
        .set({ status: 'withdrawn', closedAt: now.toISOString() })
        .where(inArray(quotes.id, replaced));
    }

    const [quote] = await tx
      .insert(quotes)
      .values({
        conversationId: c.id,
        listingId: listing.id,
        requestId: request?.id ?? null,
        kind: 'quote',
        clientUserId: c.clientUserId,
        hostUserId: viewer.id,
        status: 'sent',
        title: input.title.trim(),
        startsAt: range.start.toISOString(),
        endsAt: range.end.toISOString(),
        people: request?.people ?? null,
        productionTypeKey: request?.productionTypeKey ?? null,
        clause: input.clause.trim() || null,
        priceCents: fees.priceInCents,
        clientFeeCents: fees.clientFeeInCents,
        clientTotalCents: fees.clientTotalInCents,
        platformFeeCents: fees.platformFeeInCents,
        hostNetCents: fees.hostNetInCents,
        appliedClientBps: fees.appliedClientBps,
        appliedPlatformBps: fees.appliedPlatformBps,
        validityDays: input.validityDays,
        validUntil: validUntil.toISOString(),
        sentAt: now.toISOString(),
      })
      .returning({ id: quotes.id });
    if (!quote) throw new Error('quote_not_created');
    await tx.insert(quoteLines).values(
      input.lines.map((l, position) => ({
        quoteId: quote.id,
        position,
        kind: l.kind,
        description: l.description.trim(),
        quantity: l.quantity,
        unitCents: l.unitCents,
      })),
    );

    // A quote is an answer to every open request of the pair (decision of 2026-12-15). This runs
    // before the quoted request is closed: markRequestsResponded only touches open requests.
    await markRequestsResponded(tx, c.id, now);
    if (request) {
      await tx.update(bookingRequests).set({ status: 'quoted', closedAt: now.toISOString() }).where(eq(bookingRequests.id, request.id));
    }

    // The counter goes back to 0 before the card: the broadcast sends the new count with it.
    await tx
      .update(conversations)
      .set({ messageCount: 0, lastActivityAt: sql`now()`, hostLastReadAt: sql`now()` })
      .where(eq(conversations.id, c.id));
    await tx.insert(messages).values({ conversationId: c.id, senderUserId: viewer.id, body: '', quoteId: quote.id });

    const [host] = await tx
      .select({ name: profiles.displayName })
      .from(profiles)
      .where(and(eq(profiles.userId, viewer.id), eq(profiles.segment, 'host')));
    await notify(tx, {
      userId: c.clientUserId,
      kind: 'quote-received',
      params: { name: publicHostName(host?.name) ?? 'none', title: input.title.trim() },
      link: conversationPath('client', c.id),
      email: true,
    });
    return { ok: true as const, id: quote.id };
  });
}

// ── Withdraw and view ────────────────────────────────────────────────────────

export type WithdrawQuoteError = 'notFound' | 'notActive';

/** The Host withdraws their quote while the Client hasn't answered. The card updates by Realtime. */
export async function withdrawQuote(viewer: Viewer, id: string, conn: Conn = db, now = new Date()): Promise<{ ok: true } | { ok: false; error: WithdrawQuoteError }> {
  return conn.transaction(async (tx) => {
    const [q] = await tx.select().from(quotes).where(eq(quotes.id, id)).for('update');
    if (!q || q.hostUserId !== viewer.id || q.kind !== 'quote') return { ok: false as const, error: 'notFound' as const };
    const next = transition({ kind: 'quote', status: q.status as QuoteStatus }, 'withdraw', 'host');
    // Past its date it already expired, even if sweep hasn't marked it yet.
    if (!next || new Date(q.validUntil!).getTime() <= now.getTime()) return { ok: false as const, error: 'notActive' as const };
    await tx.update(quotes).set({ status: next, closedAt: now.toISOString() }).where(eq(quotes.id, q.id));
    await notify(tx, {
      userId: q.clientUserId,
      kind: 'quote-withdrawn',
      params: { title: q.title },
      link: conversationPath('client', q.conversationId),
      email: false,
    });
    return { ok: true as const };
  });
}

/**
 * The Client opened the conversation: the sent quotes become "Vista" (the Host sees it on the
 * card). Called when the Client marks the conversation as read.
 */
export async function markQuotesViewed(tx: Tx, conversationId: string, clientId: string, now = new Date()): Promise<number> {
  const viewed = await tx
    .update(quotes)
    .set({ status: 'viewed', viewedAt: now.toISOString() })
    .where(
      and(
        eq(quotes.conversationId, conversationId),
        eq(quotes.clientUserId, clientId),
        eq(quotes.kind, 'quote'),
        eq(quotes.status, 'sent'),
        sql`${quotes.validUntil} > ${now.toISOString()}::timestamptz`,
      ),
    )
    .returning({ id: quotes.id });
  return viewed.length;
}

// ── Cards ────────────────────────────────────────────────────────────────────

export interface QuoteCardLine {
  kind: LineKind;
  description: string;
  quantity: number;
  unitCents: number;
  amountCents: number;
}

/** A quote as one side sees it: the Client never gets the Host's commission or net. */
export interface QuoteCard {
  id: string;
  kind: QuoteKind;
  version: number;
  status: QuoteStatus;
  title: string;
  listingTitle: string;
  startsAt: string;
  endsAt: string;
  validUntil: string | null;
  lines: QuoteCardLine[];
  clause: string | null;
  note: string | null;
  priceCents: number;
  clientFeeCents: number;
  clientTotalCents: number;
  /** Only for the Host. */
  host: { platformFeeCents: number; hostNetCents: number; platformBps: number } | null;
  /** The Host can still withdraw it. */
  canWithdraw: boolean;
}

/** The cards of one conversation for the viewer's side (drafts only for the Host). */
export async function listQuoteCards(viewer: Viewer, side: Side, conversationId: string, now = new Date()): Promise<Record<string, QuoteCard>> {
  const mine = side === 'client' ? quotes.clientUserId : quotes.hostUserId;
  const rows = await db
    .select({ q: quotes, primaryLocale: listings.primaryLocale, titleEs: listings.titleEs, titleEn: listings.titleEn })
    .from(quotes)
    .innerJoin(listings, eq(listings.id, quotes.listingId))
    .where(and(eq(quotes.conversationId, conversationId), eq(mine, viewer.id), side === 'client' ? ne(quotes.status, 'draft') : undefined))
    .orderBy(asc(quotes.createdAt));
  if (rows.length === 0) return {};
  const lines = await db
    .select()
    .from(quoteLines)
    .where(inArray(quoteLines.quoteId, rows.map((r) => r.q.id)))
    .orderBy(asc(quoteLines.quoteId), asc(quoteLines.position));

  const cards: Record<string, QuoteCard> = {};
  for (const { q, ...listing } of rows) {
    const status = q.status as QuoteStatus;
    const validUntil = q.validUntil ? new Date(q.validUntil) : null;
    // Past its date but not yet marked by sweep: shown as expired already.
    const shownStatus = isActive(status) && validUntil && validUntil.getTime() <= now.getTime() ? 'expired' : status;
    cards[q.id] = {
      id: q.id,
      kind: q.kind as QuoteKind,
      version: q.version,
      status: shownStatus,
      title: q.title,
      listingTitle: titleOf(listing),
      startsAt: new Date(q.startsAt).toISOString(),
      endsAt: new Date(q.endsAt).toISOString(),
      validUntil: validUntil?.toISOString() ?? null,
      lines: lines
        .filter((l) => l.quoteId === q.id)
        .map((l) => {
          const line = { kind: l.kind as LineKind, description: l.description, quantity: l.quantity, unitCents: l.unitCents };
          return { ...line, amountCents: lineAmount(line) };
        }),
      clause: q.clause,
      note: q.note,
      priceCents: q.priceCents,
      clientFeeCents: q.clientFeeCents,
      clientTotalCents: q.clientTotalCents,
      host: side === 'host' ? { platformFeeCents: q.platformFeeCents, hostNetCents: q.hostNetCents, platformBps: q.appliedPlatformBps } : null,
      canWithdraw: side === 'host' && q.kind === 'quote' && shownStatus !== 'expired' && transition({ kind: 'quote', status }, 'withdraw', 'host') !== null,
    };
  }
  return cards;
}

// ── Expiry (sweep) ───────────────────────────────────────────────────────────

/**
 * Sent or seen quotes, and counter-offers without an answer, past their date expire. One bounded
 * batch with FOR UPDATE SKIP LOCKED; the update repeats the condition, so one answered meanwhile
 * stays as it is. The card updates by Realtime (status trigger).
 *
 * Both sides get a notice with email, in the same transaction (decision of 2026-12-21): the
 * Client learns the offer is gone, the Host that they can send a new one. Counter-offers (7b)
 * will bring their own notices.
 */
export async function expireQuotes(now = new Date(), conn: Conn = db): Promise<number> {
  return conn.transaction(async (tx) => {
    const at = now.toISOString();
    const due = await tx
      .select({ id: quotes.id })
      .from(quotes)
      .where(and(inArray(quotes.status, ['sent', 'viewed']), sql`${quotes.validUntil} <= ${at}::timestamptz`))
      .orderBy(asc(quotes.validUntil))
      .limit(JOB_BATCH_SIZE)
      .for('update', { skipLocked: true });
    if (due.length === 0) return 0;
    const expired = await tx
      .update(quotes)
      .set({ status: 'expired', closedAt: at })
      .where(and(inArray(quotes.id, due.map((r) => r.id)), inArray(quotes.status, ['sent', 'viewed'])))
      .returning({
        kind: quotes.kind,
        title: quotes.title,
        conversationId: quotes.conversationId,
        clientUserId: quotes.clientUserId,
        hostUserId: quotes.hostUserId,
      });
    for (const q of expired) {
      if (q.kind !== 'quote') continue;
      await notify(tx, {
        userId: q.clientUserId,
        kind: 'quote-expired',
        params: { title: q.title },
        link: conversationPath('client', q.conversationId),
        email: true,
      });
      await notify(tx, {
        userId: q.hostUserId,
        kind: 'quote-expired-host',
        params: { title: q.title },
        link: conversationPath('host', q.conversationId),
        email: true,
      });
    }
    return expired.length;
  });
}

export const expireQuotesJob: Job = {
  name: 'expire-quotes',
  run: () => expireQuotes(),
};
