import { addDays, isoWeekday, pad, startOfDayIn, zonedParts } from './time-zone';
import type { Interval } from './availability';

export type { Interval };

/**
 * The Host's unified calendar (N4 part 2; prototype "Calendario"): a month with marks per day
 * and one day by half hours, one column per listing. Slots are built from real instants, so a
 * day has 46, 48 or 50 half hours depending on the DST change, labeled with their Miami time.
 */

const HALF_HOUR = 30 * 60_000;

export interface DaySlot {
  /** Miami wall-clock time, 'HH:MM' (repeats twice on the autumn change). */
  label: string;
  start: Date;
  end: Date;
}

export function daySlots(date: string): DaySlot[] {
  const from = startOfDayIn(date).getTime();
  const to = startOfDayIn(addDays(date, 1)).getTime();
  const slots: DaySlot[] = [];
  for (let t = from; t < to; t += HALF_HOUR) {
    const p = zonedParts(new Date(t));
    slots.push({ label: `${pad(p.hour)}:${pad(p.minute)}`, start: new Date(t), end: new Date(t + HALF_HOUR) });
  }
  return slots;
}

export type SlotState = 'booking' | 'manual' | 'open' | 'closed';

const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;

/** A booking (with its buffer) wins over a manual block, which wins over the open hours. */
export function slotState(slot: Interval, open: readonly Interval[], manual: readonly Interval[], bookings: readonly Interval[]): SlotState {
  if (bookings.some((b) => overlaps(slot, b))) return 'booking';
  if (manual.some((m) => overlaps(slot, m))) return 'manual';
  if (open.some((o) => o.start <= slot.start && slot.end <= o.end)) return 'open';
  return 'closed';
}

/**
 * Tapping a half hour: free → blocked (merged with blocked neighbours), blocked → free (the
 * block is split around it). Returns the new manual blocks, merged and sorted.
 */
export function toggleManualSlot(manual: readonly Interval[], slot: Interval): Interval[] {
  const covering = manual.some((m) => m.start <= slot.start && slot.end <= m.end);
  let pieces: Interval[];
  if (covering) {
    pieces = manual.flatMap((m) => {
      if (!overlaps(m, slot)) return [m];
      const parts: Interval[] = [];
      if (m.start < slot.start) parts.push({ start: m.start, end: slot.start });
      if (slot.end < m.end) parts.push({ start: slot.end, end: m.end });
      return parts;
    });
  } else {
    pieces = [...manual, slot];
  }
  const sorted = pieces.sort((a, b) => a.start.getTime() - b.start.getTime());
  const merged: Interval[] = [];
  for (const x of sorted) {
    const last = merged[merged.length - 1];
    if (last && x.start.getTime() <= last.end.getTime()) {
      if (x.end > last.end) last.end = x.end;
    } else {
      merged.push({ start: x.start, end: x.end });
    }
  }
  return merged;
}

/** Cells of a month view starting on Monday: null for the blanks before day 1. */
export function monthGrid(month: string): (string | null)[] {
  const first = `${month}-01`;
  const blanks = isoWeekday(first) - 1;
  const cells: (string | null)[] = Array.from({ length: blanks }, () => null);
  for (let d = first; d.startsWith(month); d = addDays(d, 1)) cells.push(d);
  return cells;
}

/** One color per listing, in a stable order. No green: the brand reserves it for Pago Protegido and
 *  Verificado. Colors always come with the listing's name, never alone. */
export const LISTING_COLORS = ['#2563EB', '#D97706', '#7C3AED', '#DB2777', '#0891B2', '#B45309', '#4F46E5', '#BE185D'] as const;
