import 'server-only';
import { and, asc, desc, eq, inArray, lte, ne, sql } from 'drizzle-orm';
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
import { contractsOfQuotes, createContract, type ContractBadge } from '@/lib/server/contracts';
import { JOB_BATCH_SIZE, type Job } from '@/lib/server/jobs/types';
import { canBook, openWindows } from '@/lib/domain/availability';
import { canCloseRequest, type RequestStatus } from '@/lib/domain/booking-requests';
import { counterOfferDueAt, quoteValidUntil } from '@/lib/domain/deadlines';
import { calculateFees, DEFAULT_FEE_SETTINGS, feesAtRates, type FeeSettings } from '@/lib/domain/fees';
import { publicHostName } from '@/lib/domain/account-display';
import { addDays, calendarDateIn } from '@/lib/domain/time-zone';
import {
  catalogLines,
  counterError,
  instantBookEligible,
  isActive,
  lineAmount,
  negotiationStatus,
  linesTotal,
  quoteError,
  quoteTimeError,
  quotesToWithdraw,
  rejectError,
  transition,
  type CounterError,
  type LineKind,
  type QuoteError,
  type QuoteEvent,
  type QuoteActor,
  type QuoteKind,
  type QuoteLine,
  type QuoteStatus,
  type QuoteTimeError,
  type RejectReason,
} from '@/lib/domain/quotes';

// Quotes (N7 parts 7a and 7b; rules in lib/domain/quotes.ts; docs/cotizaciones.md). Only the server writes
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

type QuoteRow = typeof quotes.$inferSelect;
interface Slot {
  listingId: string;
  start: Date;
  end: Date;
}

const slotOf = (q: QuoteRow): Slot => ({ listingId: q.listingId, start: new Date(q.startsAt), end: new Date(q.endsAt) });

/**
 * Locks a quote for an answer. Always the conversation first and then the quote, the same order as
 * sendQuote (conversation, then its active quotes), so two actions on one conversation never
 * deadlock.
 */
async function lockQuote(tx: Tx, id: string): Promise<QuoteRow | null> {
  const [peek] = await tx.select({ conversationId: quotes.conversationId }).from(quotes).where(eq(quotes.id, id));
  if (!peek) return null;
  await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.id, peek.conversationId)).for('update');
  const [q] = await tx.select().from(quotes).where(eq(quotes.id, id)).for('update');
  return q ?? null;
}

/**
 * The status after `event`, only while the quote is still open: past its date it already
 * expired, even if sweep hasn't marked it yet.
 */
function openTransition(q: QuoteRow, event: QuoteEvent, actor: QuoteActor, now: Date): QuoteStatus | null {
  const next = transition({ kind: q.kind as QuoteKind, status: q.status as QuoteStatus }, event, actor);
  if (!next || !q.validUntil || new Date(q.validUntil).getTime() <= now.getTime()) return null;
  return next;
}

/** The listing's weekly hours are open and nothing else takes the slot. */
async function isSlotFree(tx: Tx, slot: Slot): Promise<boolean> {
  const weekly = await getWeeklyHours(slot.listingId, tx);
  const busy = await busyIntervals(slot.listingId, slot.start, slot.end, tx);
  return canBook({ start: slot.start, end: slot.end }, openWindows(weekly, addDays(calendarDateIn(slot.start), -1), 3), busy);
}

/**
 * Active quotes and counter-offers of the conversation for the same listing with overlapping
 * hours are withdrawn (decisions of 2026-12-21: when a new quote is sent and when one is
 * accepted). Returns their ids.
 */
async function withdrawOverlapping(tx: Tx, conversationId: string, slot: Slot, now: Date, exceptId?: string): Promise<string[]> {
  const active = await tx
    .select({ id: quotes.id, listingId: quotes.listingId, startsAt: quotes.startsAt, endsAt: quotes.endsAt })
    .from(quotes)
    .where(and(eq(quotes.conversationId, conversationId), inArray(quotes.status, ['sent', 'viewed']), exceptId ? ne(quotes.id, exceptId) : undefined))
    .for('update');
  const ids = quotesToWithdraw(
    slot,
    active.map((q) => ({ id: q.id, listingId: q.listingId, start: new Date(q.startsAt), end: new Date(q.endsAt) })),
  );
  if (ids.length) {
    await tx.update(quotes).set({ status: 'withdrawn', closedAt: now.toISOString() }).where(inArray(quotes.id, ids));
  }
  return ids;
}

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
    if (!(await isSlotFree(tx, { listingId: listing.id, ...range }))) return { ok: false as const, error: 'notFree' as const };
    const validUntil = quoteValidUntil(now, range.start, deadlineScale, input.validityDays);
    if (validUntil.getTime() <= now.getTime()) return { ok: false as const, error: 'tooSoon' as const };

    const fees = calculateFees({ priceInCents: linesTotal(input.lines), ...(await feeInputs(tx, viewer.id, c.clientUserId)) });

    // Active quotes of this conversation for the same listing and overlapping hours are replaced.
    await withdrawOverlapping(tx, c.id, { listingId: listing.id, ...range }, now);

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

// ── Reserva Inmediata (7c) ───────────────────────────────────────────────────

/**
 * Reserva Inmediata (alcance line 32; decisions of 2026-12-21 and 2026-12-28). Called by
 * createBookingRequest in its transaction, right after storing the request. When the listing has it
 * on, the start is at least 10 days ahead and the Host can be paid right now, the request becomes a
 * quote at the catalog price (hours at the hourly rate plus the cleaning fee), already accepted,
 * with its card in the chat, and its contract (N8) is created at once: the Host signed in advance
 * when turning instant book on, so their signature lands as soon as the PDF exists. Returns the
 * quote and contract ids, or null: then it stays a normal request for the Host to answer. That
 * also happens when the hours can't be blocked (taken or outside the weekly hours): the whole
 * attempt runs in a savepoint and is rolled back.
 */
export async function createInstantQuote(
  tx: Tx,
  request: typeof bookingRequests.$inferSelect,
  listing: typeof listings.$inferSelect,
  now: Date,
): Promise<{ quoteId: string; contractId: string } | null> {
  const start = new Date(request.startsAt);
  const end = new Date(request.endsAt);
  if (!listing.instantBook || !listing.hourlyPriceCents || !instantBookEligible({ start, now })) return null;
  if ((await hostQuoteReadiness(listing.hostUserId, tx)) !== 'ok') return null;

  const hours = Math.round((end.getTime() - start.getTime()) / HOUR_MS);
  const lines = catalogLines(
    {
      hourlyPriceCents: listing.hourlyPriceCents,
      dailyPriceCents: listing.dailyPriceCents,
      overtimeHourlyCents: listing.overtimeHourlyCents,
      cleaningFeeCents: listing.cleaningFeeCents,
    },
    hours,
  );
  const fees = calculateFees({ priceInCents: linesTotal(lines), ...(await feeInputs(tx, listing.hostUserId, request.clientUserId)) });
  try {
    return await tx.transaction(async (sp) => {
      // Accepted: like any acceptance, it withdraws the active quotes of the pair over the same hours.
      await withdrawOverlapping(sp, request.conversationId, { listingId: listing.id, start, end }, now);
      const at = now.toISOString();
      const [quote] = await sp
        .insert(quotes)
        .values({
          conversationId: request.conversationId,
          listingId: listing.id,
          requestId: request.id,
          kind: 'quote',
          clientUserId: request.clientUserId,
          hostUserId: listing.hostUserId,
          status: 'accepted',
          title: titleOf(listing),
          startsAt: request.startsAt,
          endsAt: request.endsAt,
          people: request.people,
          productionTypeKey: request.productionTypeKey,
          priceCents: fees.priceInCents,
          clientFeeCents: fees.clientFeeInCents,
          clientTotalCents: fees.clientTotalInCents,
          platformFeeCents: fees.platformFeeInCents,
          hostNetCents: fees.hostNetInCents,
          appliedClientBps: fees.appliedClientBps,
          appliedPlatformBps: fees.appliedPlatformBps,
          validityDays: 7,
          validUntil: quoteValidUntil(now, start, deadlineScale, 7).toISOString(),
          sentAt: at,
          respondedAt: at,
        })
        .returning();
      if (!quote) throw new Error('instant_quote_not_created');
      await sp.insert(quoteLines).values(lines.map((l, position) => ({ quoteId: quote.id, position, ...l })));
      // Closed before the contract: otherwise blocking the hours would expire this very request.
      await sp
        .update(bookingRequests)
        .set({ status: 'quoted', respondedAt: at, closedAt: at })
        .where(eq(bookingRequests.id, request.id));
      const contract = await createContract(sp, quote, now, { instant: true });
      if (!contract.ok) throw new InstantNotFree();
      // A quote reopens the chat (counter back to 0), like one the Host sends; the card is the Host's.
      await sp
        .update(conversations)
        .set({ messageCount: 0, lastActivityAt: sql`now()` })
        .where(eq(conversations.id, request.conversationId));
      await sp.insert(messages).values({ conversationId: request.conversationId, senderUserId: listing.hostUserId, body: '', quoteId: quote.id });
      const [client] = await sp
        .select({ name: profiles.displayName })
        .from(profiles)
        .where(and(eq(profiles.userId, request.clientUserId), eq(profiles.segment, 'client')));
      await notify(sp, {
        userId: listing.hostUserId,
        kind: 'instant-booking',
        params: {
          title: titleOf(listing),
          client: publicHostName(client?.name) ?? 'none',
          signed: contract.instantConsent ? 'yes' : 'no',
        },
        link: conversationPath('host', request.conversationId),
        email: true,
      });
      return { quoteId: quote.id, contractId: contract.id };
    });
  } catch (e) {
    if (e instanceof InstantNotFree) return null;
    throw e;
  }
}

/** Thrown inside the instant savepoint to roll it back when the hours can't be blocked. */
class InstantNotFree extends Error {}

// ── Withdraw and view ────────────────────────────────────────────────────────

export type WithdrawQuoteError = 'notFound' | 'notActive';

/** The Host withdraws their quote while the Client hasn't answered. The card updates by Realtime. */
export async function withdrawQuote(viewer: Viewer, id: string, conn: Conn = db, now = new Date()): Promise<{ ok: true } | { ok: false; error: WithdrawQuoteError }> {
  return conn.transaction(async (tx) => {
    const q = await lockQuote(tx, id);
    if (!q || q.hostUserId !== viewer.id || q.kind !== 'quote') return { ok: false as const, error: 'notFound' as const };
    const next = openTransition(q, 'withdraw', 'host', now);
    if (!next) return { ok: false as const, error: 'notActive' as const };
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

/**
 * The Host opened the conversation: the Client's counter-offers become "Vista". Called when the
 * Host marks the conversation as read.
 */
export async function markCountersViewed(tx: Tx, conversationId: string, hostId: string, now = new Date()): Promise<number> {
  const viewed = await tx
    .update(quotes)
    .set({ status: 'viewed', viewedAt: now.toISOString() })
    .where(
      and(
        eq(quotes.conversationId, conversationId),
        eq(quotes.hostUserId, hostId),
        eq(quotes.kind, 'counter'),
        eq(quotes.status, 'sent'),
        sql`${quotes.validUntil} > ${now.toISOString()}::timestamptz`,
      ),
    )
    .returning({ id: quotes.id });
  return viewed.length;
}

// ── Answers (7b) ─────────────────────────────────────────────────────────────

export type AnswerQuoteError = 'notFound' | 'notActive' | 'unavailable' | 'listingUnavailable' | 'notFree';

type Answer<E extends string> = Promise<{ ok: true } | { ok: false; error: E }>;

/**
 * Before an acceptance (of a quote or of a counter-offer): both accounts still active, the listing
 * still published and its hours still free. The calendar blocks the hours when the contract is
 * generated (N8); until then nothing else does.
 */
async function acceptanceError(tx: Tx, q: QuoteRow): Promise<Exclude<AnswerQuoteError, 'notFound' | 'notActive'> | null> {
  const people = await tx
    .select({ anonymizedAt: accounts.anonymizedAt })
    .from(accounts)
    .where(inArray(accounts.id, [q.clientUserId, q.hostUserId]));
  if (people.length !== 2 || people.some((p) => p.anonymizedAt)) return 'unavailable';
  const [listing] = await tx.select({ status: listings.status }).from(listings).where(eq(listings.id, q.listingId)).for('share');
  if (!listing || listing.status !== 'published') return 'listingUnavailable';
  if (!(await isSlotFree(tx, slotOf(q)))) return 'notFree';
  return null;
}

/**
 * The Client accepts a quote. The other active quotes of the conversation for the same listing
 * with overlapping hours are withdrawn (decision of 2026-12-21); the Host gets a notice with email.
 * The contract (N8) starts from the accepted quote.
 */
export async function acceptQuote(
  viewer: Viewer,
  id: string,
  conn: Conn = db,
  now = new Date(),
): Promise<{ ok: true; contractId: string } | { ok: false; error: AnswerQuoteError }> {
  return conn.transaction(async (tx) => {
    const q = await lockQuote(tx, id);
    if (!q || q.clientUserId !== viewer.id || q.kind !== 'quote' || q.status === 'draft') return { ok: false as const, error: 'notFound' as const };
    const next = openTransition(q, 'accept', 'client', now);
    if (!next) return { ok: false as const, error: 'notActive' as const };
    const blocked = await acceptanceError(tx, q);
    if (blocked) return { ok: false as const, error: blocked };
    // The contract blocks the hours now (N8); if someone got them first, nothing is written.
    const contract = await createContract(tx, { ...q, status: next }, now);
    if (!contract.ok) return { ok: false as const, error: 'notFree' as const };
    await withdrawOverlapping(tx, q.conversationId, slotOf(q), now, q.id);
    await tx.update(quotes).set({ status: next, respondedAt: now.toISOString() }).where(eq(quotes.id, q.id));
    await notify(tx, {
      userId: q.hostUserId,
      kind: 'quote-accepted',
      params: { title: q.title },
      link: conversationPath('host', q.conversationId),
      email: true,
    });
    return { ok: true as const, contractId: contract.id };
  });
}

export type RejectQuoteError = 'notFound' | 'notActive' | 'reason' | 'note';

/** The Client rejects a quote, with an optional reason and note that both sides see. */
export async function rejectQuote(
  viewer: Viewer,
  id: string,
  input: { reason: RejectReason | null; note: string },
  conn: Conn = db,
  now = new Date(),
): Answer<RejectQuoteError> {
  const invalid = rejectError(input);
  if (invalid) return { ok: false, error: invalid };
  return conn.transaction(async (tx) => {
    const q = await lockQuote(tx, id);
    if (!q || q.clientUserId !== viewer.id || q.kind !== 'quote' || q.status === 'draft') return { ok: false as const, error: 'notFound' as const };
    const next = openTransition(q, 'reject', 'client', now);
    if (!next) return { ok: false as const, error: 'notActive' as const };
    await tx
      .update(quotes)
      .set({
        status: next,
        respondedAt: now.toISOString(),
        closedAt: now.toISOString(),
        rejectReason: input.reason,
        rejectNote: input.note.trim() || null,
      })
      .where(eq(quotes.id, q.id));
    await notify(tx, {
      userId: q.hostUserId,
      kind: 'quote-rejected',
      params: { title: q.title, reason: input.reason ?? 'none' },
      link: conversationPath('host', q.conversationId),
      email: true,
    });
    return { ok: true as const };
  });
}

export type CounterQuoteError = 'notFound' | 'notActive' | 'tooSoon' | CounterError;

/**
 * The Client counter-offers: another price (before the 5%; higher or lower), a note and optionally
 * other wording for the extra clause (decisions of 2026-12-21). It is a new version linked to the
 * quote, with the same listing, hours and title, charged at the rates frozen on the quote. The
 * quote becomes "Contraoferta"; the Host has 24 h to answer (never past 24 h before the start).
 * It appears as a new card in the chat; it doesn't count toward the 20 messages.
 */
export async function counterQuote(
  viewer: Viewer,
  id: string,
  input: { priceCents: number; note: string; clause: string },
  conn: Conn = db,
  now = new Date(),
): Promise<{ ok: true; id: string } | { ok: false; error: CounterQuoteError }> {
  return conn.transaction(async (tx) => {
    const q = await lockQuote(tx, id);
    if (!q || q.clientUserId !== viewer.id || q.kind !== 'quote' || q.status === 'draft') return { ok: false as const, error: 'notFound' as const };
    const next = openTransition(q, 'counter', 'client', now);
    if (!next) return { ok: false as const, error: 'notActive' as const };
    const invalid = counterError({ priceCents: input.priceCents, originalPriceCents: q.priceCents, note: input.note, clause: input.clause });
    if (invalid) return { ok: false as const, error: invalid };
    const dueAt = counterOfferDueAt(now, new Date(q.startsAt), deadlineScale);
    if (dueAt.getTime() <= now.getTime()) return { ok: false as const, error: 'tooSoon' as const };

    const fees = feesAtRates(input.priceCents, { clientBps: q.appliedClientBps, platformBps: q.appliedPlatformBps });
    const [counter] = await tx
      .insert(quotes)
      .values({
        conversationId: q.conversationId,
        listingId: q.listingId,
        requestId: q.requestId,
        previousQuoteId: q.id,
        kind: 'counter',
        version: q.version + 1,
        clientUserId: q.clientUserId,
        hostUserId: q.hostUserId,
        status: 'sent',
        title: q.title,
        startsAt: q.startsAt,
        endsAt: q.endsAt,
        people: q.people,
        productionTypeKey: q.productionTypeKey,
        clause: input.clause.trim() || null,
        note: input.note.trim() || null,
        priceCents: fees.priceInCents,
        clientFeeCents: fees.clientFeeInCents,
        clientTotalCents: fees.clientTotalInCents,
        platformFeeCents: fees.platformFeeInCents,
        hostNetCents: fees.hostNetInCents,
        appliedClientBps: fees.appliedClientBps,
        appliedPlatformBps: fees.appliedPlatformBps,
        validUntil: dueAt.toISOString(),
        sentAt: now.toISOString(),
      })
      .returning({ id: quotes.id });
    if (!counter) throw new Error('counter_not_created');
    await tx.update(quotes).set({ status: next, respondedAt: now.toISOString() }).where(eq(quotes.id, q.id));
    await tx
      .update(conversations)
      .set({ lastActivityAt: sql`now()`, clientLastReadAt: sql`now()` })
      .where(eq(conversations.id, q.conversationId));
    await tx.insert(messages).values({ conversationId: q.conversationId, senderUserId: viewer.id, body: '', quoteId: counter.id });
    await notify(tx, {
      userId: q.hostUserId,
      kind: 'quote-countered',
      params: { title: q.title },
      link: conversationPath('host', q.conversationId),
      email: true,
    });
    return { ok: true as const, id: counter.id };
  });
}

/**
 * The Host answers a counter-offer. Accepting leaves it "Aceptada" at the Client's price (and
 * withdraws the overlapping active quotes, like any acceptance); declining ends that round: the
 * quote stays closed and the Host may send a new one. The Client gets a notice with email.
 */
export async function answerCounter(
  viewer: Viewer,
  id: string,
  answer: 'accept' | 'decline',
  conn: Conn = db,
  now = new Date(),
): Promise<{ ok: true; contractId: string | null } | { ok: false; error: AnswerQuoteError }> {
  return conn.transaction(async (tx) => {
    const q = await lockQuote(tx, id);
    if (!q || q.hostUserId !== viewer.id || q.kind !== 'counter') return { ok: false as const, error: 'notFound' as const };
    const next = openTransition(q, answer === 'accept' ? 'accept' : 'reject', 'host', now);
    if (!next) return { ok: false as const, error: 'notActive' as const };
    let contractId: string | null = null;
    if (answer === 'accept') {
      const blocked = await acceptanceError(tx, q);
      if (blocked) return { ok: false as const, error: blocked };
      const contract = await createContract(tx, { ...q, status: next }, now);
      if (!contract.ok) return { ok: false as const, error: 'notFree' as const };
      contractId = contract.id;
      await withdrawOverlapping(tx, q.conversationId, slotOf(q), now, q.id);
      await tx.update(quotes).set({ status: next, respondedAt: now.toISOString() }).where(eq(quotes.id, q.id));
    } else {
      await tx.update(quotes).set({ status: next, respondedAt: now.toISOString(), closedAt: now.toISOString() }).where(eq(quotes.id, q.id));
    }
    await notify(tx, {
      userId: q.clientUserId,
      kind: answer === 'accept' ? 'counter-accepted' : 'counter-declined',
      params: { title: q.title },
      link: conversationPath('client', q.conversationId),
      email: true,
    });
    return { ok: true as const, contractId };
  });
}

// ── "Mis cotizaciones" (7c) ──────────────────────────────────────────────────

/**
 * One negotiation, one row (decision of 2026-12-21): the quote and, if the Client answered with a
 * counter-offer, that counter, whose price and status rule (negotiationStatus). The Client never
 * gets the Host's commission or net.
 */
export interface QuoteSummary {
  /** The quote (kind quote); the favorite and the folio belong to it. */
  id: string;
  conversationId: string;
  title: string;
  listingId: string;
  listingTitle: string;
  /** The other person: the Host for the Client, the Client for the Host ("First L."). */
  otherName: string | null;
  startsAt: string;
  endsAt: string;
  status: QuoteStatus;
  /** There is a counter-offer, and these amounts are its. */
  countered: boolean;
  priceCents: number;
  clientTotalCents: number;
  /** Only for the Host. */
  hostNetCents: number | null;
  /** While it is open: until when it can be answered. */
  validUntil: string | null;
  /** Only for the Client (null for the Host). */
  favorite: boolean | null;
  updatedAt: string;
}

const QUOTE_LIST_LIMIT = 200;

/** The viewer's negotiations on one side: open ones first, then the rest, the newest first. */
export async function listMyQuotes(viewer: Viewer, side: Side, conn: Conn = db, now = new Date()): Promise<QuoteSummary[]> {
  const mine = side === 'client' ? quotes.clientUserId : quotes.hostUserId;
  const other = side === 'client' ? quotes.hostUserId : quotes.clientUserId;
  const rows = await conn
    .select({
      q: quotes,
      primaryLocale: listings.primaryLocale,
      titleEs: listings.titleEs,
      titleEn: listings.titleEn,
      otherName: profiles.displayName,
    })
    .from(quotes)
    .innerJoin(listings, eq(listings.id, quotes.listingId))
    .leftJoin(profiles, and(eq(profiles.userId, other), eq(profiles.segment, side === 'client' ? 'host' : 'client')))
    .where(and(eq(mine, viewer.id), eq(quotes.kind, 'quote'), side === 'client' ? ne(quotes.status, 'draft') : undefined))
    .orderBy(desc(quotes.createdAt))
    .limit(QUOTE_LIST_LIMIT);
  if (rows.length === 0) return [];

  // One counter-offer per quote at most (7a); the newest wins should that ever change.
  const counters = await conn
    .select()
    .from(quotes)
    .where(and(eq(quotes.kind, 'counter'), eq(mine, viewer.id), inArray(quotes.previousQuoteId, rows.map((r) => r.q.id))))
    .orderBy(asc(quotes.createdAt));
  const counterOf = new Map(counters.map((c) => [c.previousQuoteId!, c]));

  const version = (v: QuoteRow) => ({ status: v.status as QuoteStatus, validUntil: v.validUntil ? new Date(v.validUntil) : null });
  const summaries = rows.map(({ q, otherName, ...listing }): QuoteSummary => {
    const counter = counterOf.get(q.id) ?? null;
    const latest = counter ?? q;
    const status = negotiationStatus(version(q), counter ? version(counter) : null, now);
    const open = status === 'sent' || status === 'viewed' || status === 'countered';
    return {
      id: q.id,
      conversationId: q.conversationId,
      title: q.title,
      listingId: q.listingId,
      listingTitle: titleOf(listing),
      otherName: publicHostName(otherName),
      startsAt: new Date(q.startsAt).toISOString(),
      endsAt: new Date(q.endsAt).toISOString(),
      status,
      countered: counter !== null,
      priceCents: latest.priceCents,
      clientTotalCents: latest.clientTotalCents,
      hostNetCents: side === 'host' ? latest.hostNetCents : null,
      validUntil: open && latest.validUntil ? new Date(latest.validUntil).toISOString() : null,
      favorite: side === 'client' ? q.clientFavoriteAt !== null : null,
      updatedAt: new Date(latest.closedAt ?? latest.respondedAt ?? latest.sentAt ?? latest.createdAt).toISOString(),
    };
  });
  const isOpen = (s: QuoteSummary) => (s.validUntil ? 1 : 0);
  return summaries.sort((a, b) => isOpen(b) - isOpen(a) || b.updatedAt.localeCompare(a.updatedAt));
}

/**
 * The Client marks or unmarks a quote as favorite (alcance 114). Only on their own quotes, not on
 * drafts or counter-offers (the star belongs to the negotiation). It changes no status and no
 * amount; one statement, so no lock.
 */
export async function setQuoteFavorite(viewer: Viewer, id: string, favorite: boolean, conn: Conn = db, now = new Date()): Promise<{ ok: true } | { ok: false; error: 'notFound' }> {
  const updated = await conn
    .update(quotes)
    .set({ clientFavoriteAt: favorite ? now.toISOString() : null })
    .where(and(eq(quotes.id, id), eq(quotes.clientUserId, viewer.id), eq(quotes.kind, 'quote'), ne(quotes.status, 'draft')))
    .returning({ id: quotes.id });
  return updated.length > 0 ? { ok: true } : { ok: false, error: 'notFound' };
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
  /** The Client's rate, frozen on the quote (the counter-offer form previews with it). */
  clientBps: number;
  /** Only for the Host. */
  host: { platformFeeCents: number; hostNetCents: number; platformBps: number } | null;
  /** A counter-offer: the quote it answers. */
  previous: { id: string; priceCents: number } | null;
  /** Why the Client rejected it, if they said. */
  rejectReason: RejectReason | null;
  rejectNote: string | null;
  /** The Host can still withdraw it. */
  canWithdraw: boolean;
  /** The viewer can answer it now: the Client a quote (accept, reject, counter), the Host a counter-offer. */
  canAnswer: boolean;
  /** The Client's star, on a quote (not on a counter-offer); null for the Host. */
  favorite: boolean | null;
  /** Its contract (N8), once accepted. */
  contract: ContractBadge | null;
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

  const byId = new Map(rows.map((r) => [r.q.id, r.q]));
  const contractOf = await contractsOfQuotes(viewer, rows.map((r) => r.q.id), db, now);
  const cards: Record<string, QuoteCard> = {};
  for (const { q, ...listing } of rows) {
    const status = q.status as QuoteStatus;
    const validUntil = q.validUntil ? new Date(q.validUntil) : null;
    // Past its date but not yet marked by sweep: shown as expired already.
    const shownStatus = isActive(status) && validUntil && validUntil.getTime() <= now.getTime() ? 'expired' : status;
    const open = shownStatus !== 'expired' && isActive(status);
    const previous = q.previousQuoteId ? byId.get(q.previousQuoteId) : undefined;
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
      clientBps: q.appliedClientBps,
      host: side === 'host' ? { platformFeeCents: q.platformFeeCents, hostNetCents: q.hostNetCents, platformBps: q.appliedPlatformBps } : null,
      previous: previous ? { id: previous.id, priceCents: previous.priceCents } : null,
      rejectReason: (q.rejectReason as RejectReason | null) ?? null,
      rejectNote: q.rejectNote,
      canWithdraw: side === 'host' && q.kind === 'quote' && open,
      canAnswer: open && (side === 'client' ? q.kind === 'quote' : q.kind === 'counter'),
      favorite: side === 'client' && q.kind === 'quote' ? q.clientFavoriteAt !== null : null,
      contract: contractOf.get(q.id) ?? null,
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
 * Both sides get a notice with email, in the same transaction (decisions of 2026-12-21): the
 * Client learns the offer is gone, the Host that they can send a new one. A counter-offer the Host
 * didn't answer in time gets its own notices, also to both.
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
      const counter = q.kind === 'counter';
      await notify(tx, {
        userId: q.clientUserId,
        kind: counter ? 'counter-expired' : 'quote-expired',
        params: { title: q.title },
        link: conversationPath('client', q.conversationId),
        email: true,
      });
      await notify(tx, {
        userId: q.hostUserId,
        kind: counter ? 'counter-expired-host' : 'quote-expired-host',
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
