// Time zone helpers (Intl only, DST-aware). Producette lives in America/New_York (Miami):
// deadlines (lib/domain/deadlines.ts) and the hourly calendar (lib/domain/availability.ts).

export const MIAMI_TIME_ZONE = 'America/New_York';

/** Calendar date 'YYYY-MM-DD' of an instant in `timeZone`. */
export function calendarDateIn(instant: Date, timeZone: string = MIAMI_TIME_ZONE): string {
  const p = zonedParts(instant, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** The instant when `date` starts (00:00) in `timeZone`. */
export function startOfDayIn(date: string, timeZone: string = MIAMI_TIME_ZONE): Date {
  return wallClockToInstant(date, 0, timeZone);
}

/**
 * The instant of a wall-clock time: `minute` minutes after midnight of `date` in `timeZone`
 * (minute may pass 1440: it rolls into the next days). A time that does not exist because the
 * clock jumps forward (02:30 on the spring change) lands just after the jump, as clocks do.
 */
export function wallClockToInstant(date: string, minute: number, timeZone: string = MIAMI_TIME_ZONE): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const wallClockAsUtc = Date.UTC(y, m - 1, d) + minute * 60_000;
  // Two passes give the candidates on each side of a DST change.
  const first = wallClockAsUtc - offsetMs(new Date(wallClockAsUtc), timeZone);
  const second = wallClockAsUtc - offsetMs(new Date(first), timeZone);
  // Keep the candidate whose wall clock really is the one asked for (the earlier one when the
  // autumn hour repeats). None matches only inside the spring gap: take the later one, after the
  // jump.
  const matches = [first, second].filter((t) => t + offsetMs(new Date(t), timeZone) === wallClockAsUtc);
  return new Date(matches.length > 0 ? Math.min(...matches) : Math.max(first, second));
}

/** 'YYYY-MM-DD' plus `days` (calendar arithmetic, no time zone involved). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

/** ISO weekday of a calendar date: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return day === 0 ? 7 : day;
}

/** Offset of `timeZone` from UTC at `instant`, in ms (New York: −5 h or −4 h). */
export function offsetMs(instant: Date, timeZone: string = MIAMI_TIME_ZONE): number {
  const p = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

export function zonedParts(instant: Date, timeZone: string = MIAMI_TIME_ZONE) {
  let fmt = formatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, fmt);
  }
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(fmt.formatToParts(instant).find((p) => p.type === type)?.value);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

export function pad(n: number): string {
  return String(n).padStart(2, '0');
}
