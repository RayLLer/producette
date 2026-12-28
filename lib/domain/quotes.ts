/**
 * Quotes (N7; alcance 32-35 and 108-126; decisions of 2026-12-21 in section 5; docs/cotizaciones.md).
 *
 * - A quote is a card in the conversation of the Client–Host pair and a row in "Mis cotizaciones":
 *   the same record. Once sent it never changes; a counter-offer is a new version linked to it.
 * - The Host builds the price from lines pre-filled from the listing's catalog and can edit them.
 *   The total (before the Client's 5%) is at least $1. Rates and amounts are frozen on the quote
 *   (lib/domain/fees.ts), so a later change of fee_settings never touches it.
 * - The Client accepts, rejects (optional reason) or counter-offers (only another price, higher or
 *   lower, with a note and optionally another extra clause). The Host accepts or declines the
 *   counter-offer; declining ends that round. One counter-offer per quote. Accepting withdraws the
 *   other active quotes of the conversation for the same listing and overlapping hours.
 * - Deadlines come from lib/domain/deadlines.ts (quoteValidUntil, counterOfferDueAt).
 */
import { validateRequest, type RequestError } from './booking-requests';

const HOUR_MS = 3_600_000;

export const QUOTE_STATUSES = ['draft', 'sent', 'viewed', 'countered', 'accepted', 'rejected', 'withdrawn', 'expired', 'converted'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

/** quote: written by the Host. counter: the Client's counter-offer, a new version of a quote. */
export const QUOTE_KINDS = ['quote', 'counter'] as const;
export type QuoteKind = (typeof QUOTE_KINDS)[number];

/** `lapse`: the contract of an accepted quote expired unsigned or unpaid (N8). */
export type QuoteEvent = 'send' | 'view' | 'counter' | 'accept' | 'reject' | 'withdraw' | 'expire' | 'convert' | 'lapse';
export type QuoteActor = 'client' | 'host' | 'system';

/** Minimum total before the Client's 5% (decision of 2026-12-21). */
export const MIN_QUOTE_CENTS = 100;
/** Stripe's largest USD charge ($999,999.99); a technical cap, not a business rule. */
export const MAX_QUOTE_CENTS = 99_999_999;
export const MAX_QUOTE_LINES = 20;
export const MAX_LINE_QUANTITY = 999;
export const QUOTE_TITLE_MAX = 120;
export const LINE_DESCRIPTION_MAX = 120;
export const QUOTE_CLAUSE_MAX = 2000;
export const COUNTER_NOTE_MAX = 500;
/** A quote answering a request can start this close (the request already gave 48 h of notice). */
export const QUOTE_FROM_REQUEST_MIN_NOTICE_HOURS = 24;

type Rule = { from: readonly QuoteStatus[]; to: QuoteStatus; actor: QuoteActor };

/**
 * Who may move a quote from which states. Anything else is refused. The Host withdraws their own
 * quote; sending a new one over the same listing and hours withdraws the overlapping ones, counter-
 * offers included (quotesToWithdraw).
 */
const RULES: Record<QuoteKind, Partial<Record<QuoteEvent, Rule>>> = {
  quote: {
    send: { from: ['draft'], to: 'sent', actor: 'host' },
    view: { from: ['sent'], to: 'viewed', actor: 'client' },
    counter: { from: ['sent', 'viewed'], to: 'countered', actor: 'client' },
    accept: { from: ['sent', 'viewed'], to: 'accepted', actor: 'client' },
    reject: { from: ['sent', 'viewed'], to: 'rejected', actor: 'client' },
    withdraw: { from: ['sent', 'viewed'], to: 'withdrawn', actor: 'host' },
    expire: { from: ['sent', 'viewed'], to: 'expired', actor: 'system' },
    convert: { from: ['accepted'], to: 'converted', actor: 'system' },
    lapse: { from: ['accepted'], to: 'expired', actor: 'system' },
  },
  counter: {
    view: { from: ['sent'], to: 'viewed', actor: 'host' },
    accept: { from: ['sent', 'viewed'], to: 'accepted', actor: 'host' },
    reject: { from: ['sent', 'viewed'], to: 'rejected', actor: 'host' },
    withdraw: { from: ['sent', 'viewed'], to: 'withdrawn', actor: 'host' },
    expire: { from: ['sent', 'viewed'], to: 'expired', actor: 'system' },
    convert: { from: ['accepted'], to: 'converted', actor: 'system' },
    lapse: { from: ['accepted'], to: 'expired', actor: 'system' },
  },
};

/** The status after `event`, or null if that actor can't do it from the current status. */
export function transition(q: { kind: QuoteKind; status: QuoteStatus }, event: QuoteEvent, actor: QuoteActor): QuoteStatus | null {
  const rule = RULES[q.kind][event];
  if (!rule || rule.actor !== actor || !rule.from.includes(q.status)) return null;
  return rule.to;
}

/** Waiting for an answer: it can still be accepted, rejected, countered or withdrawn. */
export function isActive(status: QuoteStatus): boolean {
  return status === 'sent' || status === 'viewed';
}

// ── Lines and amounts ────────────────────────────────────────────────────────

/**
 * hours, day, overtime and cleaning come from the listing's catalog; their description is
 * optional (the card shows the kind's name in the reader's language). extra and discount need
 * one. A discount subtracts.
 */
export const LINE_KINDS = ['hours', 'day', 'overtime', 'cleaning', 'extra', 'discount'] as const;
export type LineKind = (typeof LINE_KINDS)[number];

export interface QuoteLine {
  kind: LineKind;
  /** Written by the Host, shown in its original language. */
  description: string;
  quantity: number;
  unitCents: number;
}

export function lineAmount(line: QuoteLine): number {
  const amount = line.quantity * line.unitCents;
  return line.kind === 'discount' ? -amount : amount;
}

export function linesTotal(lines: readonly QuoteLine[]): number {
  return lines.reduce((sum, l) => sum + lineAmount(l), 0);
}

interface CatalogPrices {
  hourlyPriceCents: number;
  dailyPriceCents: number | null;
  overtimeHourlyCents: number | null;
  cleaningFeeCents: number | null;
}

/** Pre-filled lines: the hours at the hourly rate, plus the cleaning fee if the listing has one. */
export function catalogLines(listing: CatalogPrices, hours: number): QuoteLine[] {
  const lines: QuoteLine[] = [{ kind: 'hours', description: '', quantity: hours, unitCents: listing.hourlyPriceCents }];
  if (listing.cleaningFeeCents) lines.push({ kind: 'cleaning', description: '', quantity: 1, unitCents: listing.cleaningFeeCents });
  return lines;
}

/** The day rate, for the Host to use instead of the hours. Null if the listing has none. */
export function dayLine(listing: CatalogPrices): QuoteLine | null {
  return listing.dailyPriceCents ? { kind: 'day', description: '', quantity: 1, unitCents: listing.dailyPriceCents } : null;
}

/** One overtime hour at the listing's rate, for the Host to add. Null if the listing has none. */
export function overtimeLine(listing: CatalogPrices): QuoteLine | null {
  return listing.overtimeHourlyCents ? { kind: 'overtime', description: '', quantity: 1, unitCents: listing.overtimeHourlyCents } : null;
}

export type QuoteError = 'title' | 'noLines' | 'tooManyLines' | 'line' | 'belowMinimum' | 'aboveMaximum' | 'clause';

function lineError(l: QuoteLine): boolean {
  const description = l.description.trim();
  if (description.length > LINE_DESCRIPTION_MAX) return true;
  if ((l.kind === 'extra' || l.kind === 'discount') && !description) return true;
  if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > MAX_LINE_QUANTITY) return true;
  return !Number.isInteger(l.unitCents) || l.unitCents < 1 || l.unitCents > MAX_QUOTE_CENTS;
}

/** What the Host wrote: title, lines and the optional extra clause. */
export function quoteError(q: { title: string; lines: readonly QuoteLine[]; clause: string }): QuoteError | null {
  const title = q.title.trim();
  if (!title || title.length > QUOTE_TITLE_MAX) return 'title';
  if (q.lines.length === 0) return 'noLines';
  if (q.lines.length > MAX_QUOTE_LINES) return 'tooManyLines';
  if (q.lines.some(lineError)) return 'line';
  const total = linesTotal(q.lines);
  if (total < MIN_QUOTE_CENTS) return 'belowMinimum';
  if (total > MAX_QUOTE_CENTS) return 'aboveMaximum';
  if (q.clause.trim().length > QUOTE_CLAUSE_MAX) return 'clause';
  return null;
}

export type QuoteTimeError = Exclude<RequestError, 'people'>;

/**
 * Date and hours of a quote. From the chat, the rules of a request (48 h to 3 months ahead, half-
 * hour steps, 1–24 whole hours). Answering a request, its hours already had 48 h of notice and the
 * Host had 24 h to answer: it only has to start more than 24 h from now, so the quote's validity
 * (capped 24 h before the start) isn't already over. The Host isn't bound by the listing's minimum
 * hours: that rule is for the Client's requests.
 */
export function quoteTimeError(input: { start: Date; hours: number; now: Date; fromRequest: boolean }): QuoteTimeError | null {
  const { start, hours, now, fromRequest } = input;
  if (!fromRequest) {
    return validateRequest({ start, hours, now, people: 1, minHours: null, capacity: null }) as QuoteTimeError | null;
  }
  if (!Number.isInteger(hours) || hours < 1 || hours > 24) return 'duration';
  if (start.getTime() <= now.getTime() + QUOTE_FROM_REQUEST_MIN_NOTICE_HOURS * HOUR_MS) return 'tooSoon';
  return null;
}

// ── Several quotes at once ──────────────────────────────────────────────────

interface Slot {
  listingId: string;
  start: Date;
  end: Date;
}

/** Ranges are [start, end): one ending when the other starts doesn't overlap. */
function overlaps(a: Slot, b: Slot): boolean {
  return a.listingId === b.listingId && a.start.getTime() < b.end.getTime() && b.start.getTime() < a.end.getTime();
}

/**
 * Active quotes (and counter-offers) that a new quote replaces: same listing, overlapping hours
 * (decision of 2026-12-21). Others stay active: a location and a service, or two date options.
 */
export function quotesToWithdraw(next: Slot, active: readonly (Slot & { id: string })[]): string[] {
  return active.filter((q) => overlaps(next, q)).map((q) => q.id);
}

// ── Counter-offer ────────────────────────────────────────────────────────────

export type CounterError = 'belowMinimum' | 'aboveMaximum' | 'samePrice' | 'note' | 'clause';

/**
 * The Client proposes only another price (before the 5%; higher or lower, it only has to change:
 * decision of 2026-12-21), with a note and optionally another extra clause.
 */
export function counterError(c: { priceCents: number; originalPriceCents: number; note: string; clause: string }): CounterError | null {
  if (!Number.isInteger(c.priceCents) || c.priceCents < MIN_QUOTE_CENTS) return 'belowMinimum';
  if (c.priceCents > MAX_QUOTE_CENTS) return 'aboveMaximum';
  if (c.priceCents === c.originalPriceCents) return 'samePrice';
  if (c.note.trim().length > COUNTER_NOTE_MAX) return 'note';
  if (c.clause.trim().length > QUOTE_CLAUSE_MAX) return 'clause';
  return null;
}

// ── Rejection ────────────────────────────────────────────────────────────────

/**
 * Why the Client rejects a quote: optional, from a short list, with an optional note (decision of
 * 2026-12-21). Both sides see it on the card. Same keys as the check in the migration.
 */
export const REJECT_REASONS = ['price', 'dates', 'foundOther', 'other'] as const;
export type RejectReason = (typeof REJECT_REASONS)[number];
export const REJECT_NOTE_MAX = 500;

export function rejectError(r: { reason: RejectReason | null; note: string }): 'reason' | 'note' | null {
  if (r.reason !== null && !(REJECT_REASONS as readonly string[]).includes(r.reason)) return 'reason';
  if (r.note.trim().length > REJECT_NOTE_MAX) return 'note';
  return null;
}

// ── Reserva Inmediata (7c) ───────────────────────────────────────────────────

/**
 * Reserva Inmediata: the request becomes a quote at the catalog price (catalogLines: hours at the
 * hourly rate plus the cleaning fee), accepted by the Host in advance (alcance line 32). Only for a
 * start at least 10 days ahead; the 3-month limit is the one of every request. Closer than that,
 * it is a normal request (decisions of 2026-12-21).
 */
export const INSTANT_BOOK_MIN_DAYS = 10;

export function instantBookEligible(input: { start: Date; now: Date }): boolean {
  return input.start.getTime() - input.now.getTime() >= INSTANT_BOOK_MIN_DAYS * 24 * HOUR_MS;
}

// ── "Mis cotizaciones" (7c) ──────────────────────────────────────────────────

interface Version {
  status: QuoteStatus;
  validUntil: Date | null;
}

/** Past its date an open version already counts as expired, even if sweep hasn't marked it yet. */
function shown(v: Version, now: Date): QuoteStatus {
  return isActive(v.status) && v.validUntil && v.validUntil.getTime() <= now.getTime() ? 'expired' : v.status;
}

/**
 * The status of a negotiation, one row in "Mis cotizaciones" (decision of 2026-12-21): its latest
 * version rules. An open counter-offer shows as "Contraoferta".
 */
export function negotiationStatus(quote: Version, counter: Version | null, now: Date): QuoteStatus {
  if (!counter) return shown(quote, now);
  const status = shown(counter, now);
  return isActive(status) ? 'countered' : status;
}

export const QUOTE_FILTERS = ['all', 'active', 'accepted', 'closed', 'favorites'] as const;
export type QuoteFilter = (typeof QUOTE_FILTERS)[number];

/** "Filtrables por estado" (alcance 114), in groups; favorites only exist for the Client. */
export function matchesQuoteFilter(status: QuoteStatus, favorite: boolean, filter: QuoteFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'active':
      return status === 'sent' || status === 'viewed' || status === 'countered';
    case 'accepted':
      return status === 'accepted' || status === 'converted';
    case 'closed':
      return status === 'rejected' || status === 'withdrawn' || status === 'expired';
    case 'favorites':
      return favorite;
  }
}
