import 'server-only';
import { and, asc, eq, gt, gte, inArray, lt, lte } from 'drizzle-orm';
import { db } from '@/lib/server/db';
import { listingCalendarBlocks, listingWeeklyHours, listings } from '@/lib/server/db/generated/schema';
import type { Viewer } from '@/lib/server/auth';
import { openWindows, type Interval, type WeeklyRange } from '@/lib/domain/availability';
import { LISTING_COLORS, daySlots, monthGrid, slotState, toggleManualSlot, type SlotState } from '@/lib/domain/calendar-view';
import { addDays, calendarDateIn, startOfDayIn } from '@/lib/domain/time-zone';
import type { ListingStatus } from '@/lib/domain/listings';

// The Host's unified calendar (N4 part 2; docs/calendario.md → Calendario del Host). Reads the
// Host's own listings only; blocking a half hour checks ownership on the listing row.

const HALF_HOUR = 30 * 60_000;

export interface CalendarListing {
  id: string;
  title: string;
  color: string;
  status: ListingStatus;
}

export interface HostCalendar {
  listings: CalendarListing[];
  /** Month cells (Monday first; null = blank) with the listings that have bookings that day. */
  month: { date: string | null; bookings: string[]; blocked: boolean }[];
  /** The chosen day, by half hours, for the listings shown. */
  day: { slots: { label: string; start: string }[]; states: Record<string, SlotState[]> };
}

async function hostListings(hostUserId: string): Promise<CalendarListing[]> {
  const rows = await db
    .select({ id: listings.id, status: listings.status, primaryLocale: listings.primaryLocale, titleEs: listings.titleEs, titleEn: listings.titleEn })
    .from(listings)
    .where(eq(listings.hostUserId, hostUserId))
    .orderBy(asc(listings.createdAt));
  return rows
    .filter((r) => r.status !== 'rejected')
    .map((r, i) => ({
      id: r.id,
      title: (r.primaryLocale === 'en' ? r.titleEn : r.titleEs) ?? '',
      color: LISTING_COLORS[i % LISTING_COLORS.length]!,
      status: r.status as ListingStatus,
    }));
}

/** Month marks and one day by half hours, for the Host's listings (or just `only`). */
export async function getHostCalendar(hostUserId: string, input: { day: string; only: string | null }): Promise<HostCalendar> {
  const all = await hostListings(hostUserId);
  const shown = input.only ? all.filter((l) => l.id === input.only) : all;
  const ids = shown.map((l) => l.id);
  const month = input.day.slice(0, 7);
  const cells = monthGrid(month);
  const monthStart = startOfDayIn(`${month}-01`);
  const monthEnd = startOfDayIn(addDays(cells.filter(Boolean).at(-1)!, 1));
  const dayStart = startOfDayIn(input.day);
  const dayEnd = startOfDayIn(addDays(input.day, 1));

  const [blocks, hours] = ids.length
    ? await Promise.all([
        db
          .select({
            listingId: listingCalendarBlocks.listingId,
            kind: listingCalendarBlocks.kind,
            start: listingCalendarBlocks.startsAt,
            end: listingCalendarBlocks.blockedUntil,
          })
          .from(listingCalendarBlocks)
          .where(
            and(
              inArray(listingCalendarBlocks.listingId, ids),
              lt(listingCalendarBlocks.startsAt, monthEnd.toISOString()),
              gt(listingCalendarBlocks.blockedUntil, monthStart.toISOString()),
            ),
          ),
        db
          .select({
            listingId: listingWeeklyHours.listingId,
            weekday: listingWeeklyHours.weekday,
            startMinute: listingWeeklyHours.startMinute,
            durationMinutes: listingWeeklyHours.durationMinutes,
          })
          .from(listingWeeklyHours)
          .where(inArray(listingWeeklyHours.listingId, ids)),
      ])
    : [[], []];

  const asInterval = (b: { start: string; end: string }): Interval => ({ start: new Date(b.start), end: new Date(b.end) });
  const monthMarks = cells.map((date) => {
    if (!date) return { date: null, bookings: [], blocked: false };
    const s = startOfDayIn(date);
    const e = startOfDayIn(addDays(date, 1));
    const touching = blocks.filter((b) => new Date(b.start) < e && new Date(b.end) > s);
    return {
      date,
      bookings: [...new Set(touching.filter((b) => b.kind === 'booking').map((b) => b.listingId))],
      blocked: touching.some((b) => b.kind === 'manual'),
    };
  });

  const slots = daySlots(input.day);
  const states: Record<string, SlotState[]> = {};
  for (const id of ids) {
    const weekly: WeeklyRange[] = hours.filter((h) => h.listingId === id);
    const open = openWindows(weekly, input.day, 1);
    const mine = blocks.filter((b) => b.listingId === id && new Date(b.start) < dayEnd && new Date(b.end) > dayStart);
    const manual = mine.filter((b) => b.kind === 'manual').map(asInterval);
    const bookings = mine.filter((b) => b.kind === 'booking').map(asInterval);
    states[id] = slots.map((s) => slotState(s, open, manual, bookings));
  }

  return {
    listings: all,
    month: monthMarks,
    day: { slots: slots.map((s) => ({ label: s.label, start: s.start.toISOString() })), states },
  };
}

export type ToggleError = 'notFound' | 'invalidSlot' | 'past' | 'closed' | 'booked';

/**
 * Tapping a half hour of one of the viewer's listings: blocks it if free, frees it if blocked.
 * Booked hours and closed or past hours cannot be touched. One transaction, listing row locked.
 */
export async function toggleCalendarSlot(
  viewer: Viewer,
  listingId: string,
  slotStart: Date,
  now: Date = new Date(),
): Promise<{ ok: true; blocked: boolean } | { ok: false; error: ToggleError }> {
  if (Number.isNaN(slotStart.getTime()) || slotStart.getTime() % HALF_HOUR !== 0) return { ok: false, error: 'invalidSlot' };
  if (slotStart < now) return { ok: false, error: 'past' };
  const slot: Interval = { start: slotStart, end: new Date(slotStart.getTime() + HALF_HOUR) };

  return db.transaction(async (tx) => {
    const [row] = await tx.select({ host: listings.hostUserId }).from(listings).where(eq(listings.id, listingId)).for('update');
    if (!row || row.host !== viewer.id) return { ok: false as const, error: 'notFound' as const };

    const date = calendarDateIn(slotStart);
    const weekly = await tx
      .select({ weekday: listingWeeklyHours.weekday, startMinute: listingWeeklyHours.startMinute, durationMinutes: listingWeeklyHours.durationMinutes })
      .from(listingWeeklyHours)
      .where(eq(listingWeeklyHours.listingId, listingId));
    const open = openWindows(weekly, addDays(date, -1), 3);

    // Blocks touching the slot (adjacent ones too, to merge with them).
    const near = await tx
      .select({ id: listingCalendarBlocks.id, kind: listingCalendarBlocks.kind, start: listingCalendarBlocks.startsAt, end: listingCalendarBlocks.blockedUntil })
      .from(listingCalendarBlocks)
      .where(
        and(
          eq(listingCalendarBlocks.listingId, listingId),
          lte(listingCalendarBlocks.startsAt, slot.end.toISOString()),
          gte(listingCalendarBlocks.blockedUntil, slot.start.toISOString()),
        ),
      );
    const bookings = near.filter((b) => b.kind === 'booking').map((b) => ({ start: new Date(b.start), end: new Date(b.end) }));
    const manualRows = near.filter((b) => b.kind === 'manual');
    const manual = manualRows.map((b) => ({ start: new Date(b.start), end: new Date(b.end) }));
    const state = slotState(slot, open, manual, bookings);
    if (state === 'booking') return { ok: false as const, error: 'booked' as const };
    if (state === 'closed') return { ok: false as const, error: 'closed' as const };

    const next = toggleManualSlot(manual, slot);
    if (manualRows.length) await tx.delete(listingCalendarBlocks).where(inArray(listingCalendarBlocks.id, manualRows.map((r) => r.id)));
    if (next.length) {
      await tx.insert(listingCalendarBlocks).values(
        next.map((b) => ({
          listingId,
          kind: 'manual',
          startsAt: b.start.toISOString(),
          endsAt: b.end.toISOString(),
          blockedUntil: b.end.toISOString(),
        })),
      );
    }
    return { ok: true as const, blocked: state === 'open' };
  });
}
