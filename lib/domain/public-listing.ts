import { SLOT_MINUTES, type Interval } from './availability';
import { addDays, startOfDayIn } from './time-zone';

/**
 * Public listing page (N5; docs/explorar.md → Ficha). Texts are shown in their original
 * language, never translated (CLAUDE.md → Idiomas); availability shows the free hours where a
 * booking of the listing's minimum length can start.
 */

export type Locale = 'es' | 'en';

/** How far ahead the public calendar goes (a navigation bound, not a booking rule). */
export const PUBLIC_CALENDAR_DAYS = 365;

function filled(text: string | null | undefined): text is string {
  return typeof text === 'string' && text.trim().length > 0;
}

/**
 * The language whose texts are shown: the viewer's, when the Host wrote title and description
 * in it; otherwise the listing's original language.
 */
export function listingTextLocale(
  l: { primaryLocale: Locale; titleEs: string | null; titleEn: string | null; descriptionEs: string | null; descriptionEn: string | null },
  viewer: Locale,
): Locale {
  const has = viewer === 'es' ? filled(l.titleEs) && filled(l.descriptionEs) : filled(l.titleEn) && filled(l.descriptionEn);
  return has ? viewer : l.primaryLocale;
}

/** One text in the chosen language, or in the other one when the Host wrote only that. */
export function localizedText(es: string | null, en: string | null, locale: Locale): string | null {
  const [first, second] = locale === 'es' ? [es, en] : [en, es];
  if (filled(first)) return first;
  if (filled(second)) return second;
  return null;
}

/** Shortest booking: the listing's minimum hours, or one slot without a minimum. */
export function minBookingMinutes(minHours: number | null): number {
  return minHours ? minHours * 60 : SLOT_MINUTES;
}

const ms = (minutes: number) => minutes * 60_000;

/** Free intervals from the next half hour on, keeping those long enough for one booking. */
export function bookableRanges(free: readonly Interval[], minMinutes: number, now: Date): Interval[] {
  const step = ms(SLOT_MINUTES);
  const from = Math.ceil(now.getTime() / step) * step;
  const out: Interval[] = [];
  for (const f of free) {
    const start = Math.max(f.start.getTime(), from);
    if (f.end.getTime() - start >= ms(minMinutes)) out.push({ start: new Date(start), end: f.end });
  }
  return out;
}

/**
 * Ranges where a booking can start on `date` (Miami). A range that began the day before is
 * clipped to midnight; the end is not, since a booking may run past midnight.
 */
export function rangesStartingOn(date: string, ranges: readonly Interval[], minMinutes: number): Interval[] {
  const dayStart = startOfDayIn(date).getTime();
  const dayEnd = startOfDayIn(addDays(date, 1)).getTime();
  const out: Interval[] = [];
  for (const r of ranges) {
    const start = Math.max(r.start.getTime(), dayStart);
    if (start >= dayEnd || r.end.getTime() - start < ms(minMinutes)) continue;
    out.push({ start: new Date(start), end: r.end });
  }
  return out;
}

export function daysWithFreeTime(dates: readonly string[], ranges: readonly Interval[], minMinutes: number): Set<string> {
  return new Set(dates.filter((d) => rangesStartingOn(d, ranges, minMinutes).length > 0));
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The date asked in the URL when it is a real day from today to a year ahead; today otherwise. */
export function publicDateWindow(requested: string | undefined, today: string): string {
  if (!requested || !ISO_DATE.test(requested)) return today;
  const parsed = new Date(`${requested}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== requested) return today;
  if (requested < today || requested > addDays(today, PUBLIC_CALENDAR_DAYS)) return today;
  return requested;
}

// Readable URLs (decision of 2026-12-14): /listings/<slug-of-the-title>-<id>. The id finds the
// listing; the slug is for people and search engines. A URL with an old or missing slug is
// redirected to the current one, so renaming a listing never breaks a link.

const SLUG_MAX = 60;
const UUID_TAIL = /(?:^|-)([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export function slugify(text: string): string {
  const words = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  let slug = '';
  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word;
    if (next.length > SLUG_MAX) break;
    slug = next;
  }
  return slug;
}

export function listingSegment(title: string, id: string): string {
  const slug = slugify(title);
  return slug ? `${slug}-${id}` : id;
}

/** The listing id at the end of the URL segment, or null. */
export function listingIdFrom(segment: string): string | null {
  return segment.match(UUID_TAIL)?.[1]?.toLowerCase() ?? null;
}
