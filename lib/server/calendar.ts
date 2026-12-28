import 'server-only';
import { and, asc, eq, lt, gt } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import { listingCalendarBlocks, listingWeeklyHours, listings } from '@/lib/server/db/generated/schema';
import {
  blockedUntil,
  canBook,
  freeIntervals,
  openWindows,
  validateWeeklyHours,
  type Interval,
  type WeeklyHoursError,
  type WeeklyRange,
} from '@/lib/domain/availability';
import { addDays, calendarDateIn, startOfDayIn } from '@/lib/domain/time-zone';

// Hourly calendar of listings (N4; lib/domain/availability.ts has the rules). The weekly hours
// and the buffer are edited in the listing form; the blocks are the Host's manual ones (N4.2)
// and the bookings (N8), which never overlap thanks to the exclusion constraint.

type Conn = Tx | typeof db;

export async function getWeeklyHours(listingId: string, conn: Conn = db): Promise<WeeklyRange[]> {
  const rows = await conn
    .select({ weekday: listingWeeklyHours.weekday, startMinute: listingWeeklyHours.startMinute, durationMinutes: listingWeeklyHours.durationMinutes })
    .from(listingWeeklyHours)
    .where(eq(listingWeeklyHours.listingId, listingId))
    .orderBy(asc(listingWeeklyHours.weekday), asc(listingWeeklyHours.startMinute));
  return rows;
}

/**
 * Replaces the weekly hours and the buffer of a listing inside the caller's transaction (the
 * listing row is already locked and its ownership checked). Both apply at once, also on a
 * published listing: they are operational details (decision of 2026-12-13).
 */
export async function saveSchedule(
  tx: Tx,
  listingId: string,
  input: { weeklyHours: WeeklyRange[]; bufferMinutes: number },
): Promise<{ ok: true } | { ok: false; error: WeeklyHoursError }> {
  const errors = validateWeeklyHours(input.weeklyHours);
  if (errors.length > 0) return { ok: false, error: errors[0]! };
  await tx.update(listings).set({ bufferMinutes: input.bufferMinutes }).where(eq(listings.id, listingId));
  await tx.delete(listingWeeklyHours).where(eq(listingWeeklyHours.listingId, listingId));
  if (input.weeklyHours.length > 0) {
    await tx.insert(listingWeeklyHours).values(input.weeklyHours.map((r) => ({ listingId, ...r })));
  }
  return { ok: true };
}

/** Busy intervals (manual blocks and bookings with their buffer) overlapping [from, to). */
export async function busyIntervals(listingId: string, from: Date, to: Date, conn: Conn = db): Promise<Interval[]> {
  const rows = await conn
    .select({ start: listingCalendarBlocks.startsAt, end: listingCalendarBlocks.blockedUntil })
    .from(listingCalendarBlocks)
    .where(
      and(
        eq(listingCalendarBlocks.listingId, listingId),
        lt(listingCalendarBlocks.startsAt, to.toISOString()),
        gt(listingCalendarBlocks.blockedUntil, from.toISOString()),
      ),
    );
  return rows.map((r) => ({ start: new Date(r.start), end: new Date(r.end) }));
}

/** Free hours of a listing for `days` days from `fromDate` (Miami). The caller authorizes. */
export async function listingAvailability(listingId: string, fromDate: string, days: number): Promise<Interval[]> {
  const from = startOfDayIn(fromDate);
  const to = startOfDayIn(addDays(fromDate, days));
  const [hours, busy] = await Promise.all([getWeeklyHours(listingId), busyIntervals(listingId, from, to)]);
  return freeIntervals(openWindows(hours, fromDate, days), busy);
}

export type BookingBlockError = 'notBookable' | 'overlap';

/**
 * Blocks the hours of a booking plus the listing's buffer, inside the caller's transaction (N8:
 * when the contract is generated). Checks the weekly hours and the busy blocks first; if another
 * booking got in at the same instant, the exclusion constraint refuses it (SQLSTATE 23P01).
 */
export async function blockBooking(
  tx: Tx,
  listingId: string,
  range: Interval,
): Promise<{ ok: true; id: string; blockedUntil: Date } | { ok: false; error: BookingBlockError }> {
  const [listing] = await tx
    .select({ bufferMinutes: listings.bufferMinutes })
    .from(listings)
    .where(eq(listings.id, listingId))
    .for('update');
  if (!listing) return { ok: false, error: 'notBookable' };

  // Weekly hours of the days the range touches (one day before for ranges crossing midnight).
  const fromDate = addDays(calendarDateIn(range.start), -1);
  const days = Math.ceil((range.end.getTime() - range.start.getTime()) / (24 * 3600_000)) + 3;
  const until = blockedUntil(range.end, listing.bufferMinutes);
  const [hours, busy] = await Promise.all([
    getWeeklyHours(listingId, tx),
    busyIntervals(listingId, range.start, until, tx),
  ]);
  // The booking itself must fit the open hours; its buffer only has to be free of other blocks.
  if (!canBook(range, openWindows(hours, fromDate, days), busy)) return { ok: false, error: 'notBookable' };
  if (busy.some((b) => b.start < until && b.end > range.start)) return { ok: false, error: 'overlap' };

  try {
    // In a savepoint: if the exclusion constraint refuses it, only this insert rolls back and the
    // caller's transaction (the acceptance of a quote) can still answer "not free".
    const [row] = await tx.transaction((sp) =>
      sp
        .insert(listingCalendarBlocks)
        .values({
          listingId,
          kind: 'booking',
          startsAt: range.start.toISOString(),
          endsAt: range.end.toISOString(),
          blockedUntil: until.toISOString(),
        })
        .returning({ id: listingCalendarBlocks.id }),
    );
    return { ok: true, id: row!.id, blockedUntil: until };
  } catch (err) {
    const code = (err as { cause?: { code?: string }; code?: string })?.cause?.code ?? (err as { code?: string })?.code;
    if (code === '23P01') return { ok: false, error: 'overlap' };
    throw err;
  }
}
