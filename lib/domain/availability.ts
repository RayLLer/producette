import { addDays, isoWeekday, startOfDayIn, wallClockToInstant } from './time-zone';

/**
 * Hourly calendar of a listing (N4; CLAUDE.md → Calendario; decisions of 2026-12-13 in the
 * alcance, section 5):
 * - Weekly hours per listing in Miami time, in 30-minute steps; a range may cross midnight.
 * - One booking at a time per listing. A booking blocks its hours plus the listing's buffer
 *   after it (0–8 h, 30-minute steps; default 1 h for locations, 0 for services), so two
 *   consecutive bookings always keep at least the first one's buffer.
 * - Manual blocks of the Host and blocked bookings are "busy"; free = open hours − busy.
 * Instants are Date (UTC); wall-clock conversions are DST-aware (lib/domain/time-zone.ts).
 */

export const SLOT_MINUTES = 30;
export const MAX_RANGE_MINUTES = 24 * 60;
export const MAX_BUFFER_MINUTES = 8 * 60;
export const BUFFER_DEFAULT_MINUTES = { location: 60, service: 0 } as const;

export interface WeeklyRange {
  /** ISO weekday: 1 = Monday … 7 = Sunday. */
  weekday: number;
  /** Minutes after local midnight when it opens (0 … 1410, multiple of 30). */
  startMinute: number;
  /** Length in minutes (30 … 1440, multiple of 30); it may pass midnight. */
  durationMinutes: number;
}

export interface Interval {
  start: Date;
  end: Date;
}

export type WeeklyHoursError = 'weekday' | 'step' | 'duration' | 'overlap';

/** Problems of a weekly schedule (empty = valid). Ranges must not overlap, across midnight too. */
export function validateWeeklyHours(ranges: readonly WeeklyRange[]): WeeklyHoursError[] {
  const errors = new Set<WeeklyHoursError>();
  for (const r of ranges) {
    if (!Number.isInteger(r.weekday) || r.weekday < 1 || r.weekday > 7) errors.add('weekday');
    if (r.startMinute % SLOT_MINUTES !== 0 || r.startMinute < 0 || r.startMinute >= 24 * 60) errors.add('step');
    if (r.durationMinutes % SLOT_MINUTES !== 0 || r.durationMinutes < SLOT_MINUTES || r.durationMinutes > MAX_RANGE_MINUTES) {
      errors.add('duration');
    }
  }
  if (errors.size > 0) return [...errors];

  // Minutes of the week (Monday 00:00 = 0); a range may wrap past Sunday into Monday.
  const WEEK = 7 * 24 * 60;
  const spans = ranges.flatMap((r) => {
    const start = (r.weekday - 1) * 24 * 60 + r.startMinute;
    const end = start + r.durationMinutes;
    return end <= WEEK ? [[start, end]] : [[start, WEEK], [0, end - WEEK]];
  });
  spans.sort((a, b) => a[0]! - b[0]!);
  for (let i = 1; i < spans.length; i++) {
    if (spans[i]![0]! < spans[i - 1]![1]!) return ['overlap'];
  }
  return [];
}

/**
 * Open hours of `days` calendar days starting at `fromDate` (Miami), as real instants, sorted,
 * merged and clipped to those days. Ranges that started the day before and cross midnight count.
 */
export function openWindows(ranges: readonly WeeklyRange[], fromDate: string, days: number): Interval[] {
  const from = startOfDayIn(fromDate);
  const to = startOfDayIn(addDays(fromDate, days));
  const windows: Interval[] = [];
  for (let i = -1; i < days; i++) {
    const date = addDays(fromDate, i);
    const weekday = isoWeekday(date);
    for (const r of ranges) {
      if (r.weekday !== weekday) continue;
      const start = wallClockToInstant(date, r.startMinute);
      const end = wallClockToInstant(date, r.startMinute + r.durationMinutes);
      const s = Math.max(start.getTime(), from.getTime());
      const e = Math.min(end.getTime(), to.getTime());
      if (s < e) windows.push({ start: new Date(s), end: new Date(e) });
    }
  }
  return merge(windows);
}

/** Open hours minus busy ones (manual blocks and bookings with their buffer). */
export function freeIntervals(open: readonly Interval[], busy: readonly Interval[]): Interval[] {
  const blocks = merge(busy);
  const free: Interval[] = [];
  for (const w of merge(open)) {
    let cursor = w.start.getTime();
    const end = w.end.getTime();
    for (const b of blocks) {
      const bs = b.start.getTime();
      const be = b.end.getTime();
      if (be <= cursor || bs >= end) continue;
      if (bs > cursor) free.push({ start: new Date(cursor), end: new Date(bs) });
      cursor = Math.max(cursor, be);
      if (cursor >= end) break;
    }
    if (cursor < end) free.push({ start: new Date(cursor), end: new Date(end) });
  }
  return free;
}

/** A range can be booked: aligned to 30 minutes, not empty, inside one free interval. */
export function canBook(range: Interval, open: readonly Interval[], busy: readonly Interval[]): boolean {
  const s = range.start.getTime();
  const e = range.end.getTime();
  const step = SLOT_MINUTES * 60_000;
  if (!(s < e) || s % step !== 0 || e % step !== 0) return false;
  return freeIntervals(open, busy).some((f) => f.start.getTime() <= s && e <= f.end.getTime());
}

export function isValidBuffer(minutes: number): boolean {
  return Number.isInteger(minutes) && minutes >= 0 && minutes <= MAX_BUFFER_MINUTES && minutes % SLOT_MINUTES === 0;
}

/** End of what a booking blocks: its end plus the listing's buffer (stored on the booking). */
export function blockedUntil(end: Date, bufferMinutes: number): Date {
  return new Date(end.getTime() + bufferMinutes * 60_000);
}

function merge(intervals: readonly Interval[]): Interval[] {
  const sorted = [...intervals].sort((a, b) => a.start.getTime() - b.start.getTime());
  const out: Interval[] = [];
  for (const x of sorted) {
    const last = out[out.length - 1];
    if (last && x.start.getTime() <= last.end.getTime()) {
      if (x.end > last.end) last.end = x.end;
    } else {
      out.push({ start: x.start, end: x.end });
    }
  }
  return out;
}
