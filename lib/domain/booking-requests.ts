/**
 * Booking requests (N6; alcance 31 and 89; decisions of 2026-12-15 in section 5; docs/solicitudes.md).
 *
 * - A request asks for a date, a start time, whole hours, people and a production type. It lives
 *   in the conversation of the Client–Host pair, one per pair across all the Host's listings.
 * - The start is at least 48 h away and at most on the day 3 months ahead (Miami). Both are tied
 *   to the event date, so they are never scaled by DEADLINE_SCALE.
 * - The Host has 24 h (DEADLINE_HOURS.requestResponse, scaled) to respond: a message (N6 part 2),
 *   a quote (N7) or declining. Without a response the request expires; an answered one stays open
 *   until it becomes a quote, is declined or withdrawn, or its date arrives.
 * - One open request per Client and listing.
 */
import { SLOT_MINUTES, type Interval } from './availability';
import { calendarDateIn } from './time-zone';

export const REQUEST_MIN_NOTICE_HOURS = 48;
export const REQUEST_MAX_AHEAD_MONTHS = 3;
/** Whole hours, like the hourly price; never longer than one calendar range (24 h). */
export const REQUEST_MAX_HOURS = 24;
/** Upper bound for people when the listing has no capacity (services). */
export const MAX_PEOPLE = 999;

export const REQUEST_STATUSES = ['open', 'declined', 'withdrawn', 'expired', 'quoted'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

/**
 * Why a request expired: nobody responded in time, its date arrived while it was still open, or
 * (N8) a contract took its hours.
 */
export const EXPIRED_REASONS = ['no_response', 'date_passed', 'slot_taken'] as const;
export type ExpiredReason = (typeof EXPIRED_REASONS)[number];

const HOUR_MS = 3_600_000;

/** Last day (Miami) a request can start on: the same day 3 months later, or the month's last day. */
export function latestRequestDate(today: string): string {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const monthIndex = m - 1 + REQUEST_MAX_AHEAD_MONTHS;
  const year = y + Math.floor(monthIndex / 12);
  const month = (monthIndex % 12) + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Earliest instant a request can start at. */
export function earliestRequestStart(now: Date): Date {
  return new Date(now.getTime() + REQUEST_MIN_NOTICE_HOURS * HOUR_MS);
}

export type RequestError = 'tooSoon' | 'tooFar' | 'step' | 'duration' | 'people';

/** The rules that don't need the calendar. The server also checks the free hours (canBook). */
export function validateRequest(input: {
  start: Date;
  hours: number;
  people: number;
  now: Date;
  minHours: number | null;
  capacity: number | null;
}): RequestError | null {
  const { start, hours, people, now } = input;
  if (start.getTime() % (SLOT_MINUTES * 60_000) !== 0) return 'step';
  if (start.getTime() < earliestRequestStart(now).getTime()) return 'tooSoon';
  if (calendarDateIn(start) > latestRequestDate(calendarDateIn(now))) return 'tooFar';
  if (!Number.isInteger(hours) || hours < (input.minHours ?? 1) || hours > REQUEST_MAX_HOURS) return 'duration';
  if (!Number.isInteger(people) || people < 1 || people > (input.capacity ?? MAX_PEOPLE)) return 'people';
  return null;
}

/**
 * Start times (every half hour) where `hours` fit inside one of the free `ranges` and respect the
 * notice. `ranges` are the free ranges that start on the chosen day (rangesStartingOn).
 */
export function requestStartOptions(ranges: readonly Interval[], hours: number, now: Date): Date[] {
  const step = SLOT_MINUTES * 60_000;
  const length = hours * HOUR_MS;
  const earliest = Math.ceil(earliestRequestStart(now).getTime() / step) * step;
  const out: Date[] = [];
  for (const r of ranges) {
    const first = Math.max(Math.ceil(r.start.getTime() / step) * step, earliest);
    for (let s = first; s + length <= r.end.getTime(); s += step) out.push(new Date(s));
  }
  return out;
}

export type CanRequest = 'ok' | 'ownListing' | 'notBookable' | 'alreadyRequested';

export function canRequest(input: { isOwner: boolean; bookable: boolean; hasOpenRequest: boolean }): CanRequest {
  if (input.isOwner) return 'ownListing';
  if (!input.bookable) return 'notBookable';
  if (input.hasOpenRequest) return 'alreadyRequested';
  return 'ok';
}

/** Unanswered past its deadline: it has expired, even if the job hasn't marked it yet. */
function lapsed(r: { respondedAt: Date | null; responseDueAt: Date }, now: Date): boolean {
  return r.respondedAt === null && now.getTime() >= r.responseDueAt.getTime();
}

/** The Host declines or the Client withdraws: only an open request that hasn't expired. */
export function canCloseRequest(r: { status: RequestStatus; respondedAt: Date | null; responseDueAt: Date; now: Date }): boolean {
  return r.status === 'open' && !lapsed(r, r.now);
}

/** What the expiry job does with an open request: nothing yet, or expire it with a reason. */
export function closedReason(r: { respondedAt: Date | null; responseDueAt: Date; startsAt: Date; now: Date }): ExpiredReason | null {
  if (lapsed(r, r.now)) return 'no_response';
  if (r.now.getTime() >= r.startsAt.getTime()) return 'date_passed';
  return null;
}
