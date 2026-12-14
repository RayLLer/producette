import { publicDateWindow } from './public-listing';

/**
 * Explore (N5; alcance 78–88; prototype "Explorar"; docs/explorar.md → Explorar). The filters
 * live in the URL, so a search can be shared and Google can follow its links. Invalid values
 * are ignored, never an error page.
 */

export const EXPLORE_KINDS = ['all', 'location', 'service'] as const;
export type ExploreKind = (typeof EXPLORE_KINDS)[number];
export const EXPLORE_SORTS = ['default', 'price', 'rating'] as const;
export type ExploreSort = (typeof EXPLORE_SORTS)[number];
export const EXPLORE_RATES = ['hour', 'day'] as const;
export type ExploreRate = (typeof EXPLORE_RATES)[number];
export const EXPLORE_VIEWS = ['list', 'map'] as const;
export type ExploreView = (typeof EXPLORE_VIEWS)[number];

export const EXPLORE_PAGE_SIZE = 24;
export const SEARCH_MAX_LENGTH = 80;
/** Options offered as buttons (prototype); the URL accepts any whole number of dollars. */
export const MAX_PRICE_OPTIONS: Record<ExploreRate, readonly number[]> = { hour: [75, 150, 300], day: [600, 1200, 2000] };
export const CAPACITY_OPTIONS = [25, 50] as const;

export interface ExploreFilters {
  q: string;
  kind: ExploreKind;
  /** Catalog type key. */
  type: string | null;
  /** Zone key. */
  zone: string | null;
  /** Minimum people (locations only). */
  cap: number | null;
  rate: ExploreRate;
  /** Maximum price per hour or per day, in whole dollars. */
  max: number | null;
  /** Only listings with free hours that day (Miami), unless `busy`. */
  date: string | null;
  /** With a date: also show the listings without free hours that day. */
  busy: boolean;
  sort: ExploreSort;
  /** List of cards, or map of the locations (not a filter). */
  view: ExploreView;
  page: number;
}

export const DEFAULT_FILTERS: ExploreFilters = {
  q: '',
  kind: 'all',
  type: null,
  zone: null,
  cap: null,
  rate: 'hour',
  max: null,
  date: null,
  busy: false,
  sort: 'default',
  view: 'list',
  page: 1,
};

type Params = Record<string, string | string[] | undefined>;

const KEY = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function first(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function oneOf<T extends string>(list: readonly T[], v: string | undefined, fallback: T): T {
  return list.includes(v as T) ? (v as T) : fallback;
}

function whole(v: string | undefined, min: number, max: number): number | null {
  if (!v || !/^\d{1,7}$/.test(v)) return null;
  const n = Number(v);
  return n >= min && n <= max ? n : null;
}

function key(v: string | undefined): string | null {
  return v && v.length <= 40 && KEY.test(v) ? v : null;
}

export function parseExploreParams(params: Params, today: string): ExploreFilters {
  const rawDate = first(params['date']);
  const date = rawDate && publicDateWindow(rawDate, today) === rawDate ? rawDate : null;
  return {
    q: (first(params['q']) ?? '').trim().slice(0, SEARCH_MAX_LENGTH),
    kind: oneOf(EXPLORE_KINDS, first(params['kind']), 'all'),
    type: key(first(params['type'])),
    zone: key(first(params['zone'])),
    cap: whole(first(params['cap']), 1, 5000),
    rate: oneOf(EXPLORE_RATES, first(params['rate']), 'hour'),
    max: whole(first(params['max']), 1, 100_000),
    date,
    busy: date !== null && first(params['busy']) === '1',
    sort: oneOf(EXPLORE_SORTS, first(params['sort']), 'default'),
    view: oneOf(EXPLORE_VIEWS, first(params['view']), 'list'),
    page: whole(first(params['page']), 1, 1000) ?? 1,
  };
}

/**
 * Query string ('' or '?a=b…') for the filters with `changes` applied. Any change other than the
 * page goes back to page 1; without a date, "show busy ones" goes away too.
 */
export function exploreQuery(filters: ExploreFilters, changes: Partial<ExploreFilters> = {}): string {
  const onlyPage = Object.keys(changes).length > 0 && Object.keys(changes).every((k) => k === 'page');
  const f = { ...filters, ...changes, page: onlyPage ? (changes.page ?? 1) : Object.keys(changes).length ? 1 : filters.page };
  if (!f.date) f.busy = false;
  const out = new URLSearchParams();
  if (f.q) out.set('q', f.q);
  if (f.kind !== 'all') out.set('kind', f.kind);
  if (f.type) out.set('type', f.type);
  if (f.zone) out.set('zone', f.zone);
  if (f.cap !== null) out.set('cap', String(f.cap));
  if (f.rate !== 'hour') out.set('rate', f.rate);
  if (f.max !== null) out.set('max', String(f.max));
  if (f.date) out.set('date', f.date);
  if (f.busy) out.set('busy', '1');
  if (f.sort !== 'default') out.set('sort', f.sort);
  if (f.view !== 'list') out.set('view', f.view);
  if (f.page > 1) out.set('page', String(f.page));
  const s = out.toString();
  return s ? `?${s}` : '';
}

/**
 * Path and query for the filters with `changes` applied. A type with its own page (category,
 * decision of 2026-12-14) goes to /miami/<slug> without ?type; no type, to /explore. A type
 * without a page (inactive or unknown) stays as a parameter.
 */
export function explorePath(filters: ExploreFilters, changes: Partial<ExploreFilters>, slugOf: (typeKey: string) => string | null): string {
  const type = 'type' in changes ? (changes.type ?? null) : filters.type;
  const rest: Partial<ExploreFilters> = { ...changes };
  delete rest.type;
  // Changing the type alone is a change of search: back to page 1.
  if ('type' in changes && type !== filters.type && Object.keys(rest).length === 0) rest.page = 1;
  const slug = type ? slugOf(type) : null;
  if (slug) return `/miami/${slug}${exploreQuery({ ...filters, type: null }, rest)}`;
  return `/explore${exploreQuery({ ...filters, type }, rest)}`;
}

/** Filters that narrow the results (shown as removable chips). */
export function activeFilterCount(f: ExploreFilters): number {
  return [f.q !== '', f.zone !== null, f.cap !== null, f.max !== null, f.date !== null, f.busy].filter(Boolean).length;
}

export interface ExploreItem {
  id: string;
  /** Ranking score; null until the listing is ranked (it then goes last). */
  score: number | null;
  /** Price for the chosen rate, in cents; null when the listing has none. */
  priceCents: number | null;
  /** Rating component of the ranking: 40 × adjusted average / 5, so it orders like the average. */
  ratingPoints: number;
  publishedAt: Date | null;
}

function byRanking(a: ExploreItem, b: ExploreItem): number {
  const sa = a.score ?? Number.NEGATIVE_INFINITY;
  const sb = b.score ?? Number.NEGATIVE_INFINITY;
  if (sa !== sb) return sb > sa ? 1 : -1;
  const pa = a.publishedAt?.getTime() ?? 0;
  const pb = b.publishedAt?.getTime() ?? 0;
  if (pa !== pb) return pb - pa;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Default: the ranking. By price or by rating, the ranking breaks ties (alcance 412). */
export function sortExplore<T extends ExploreItem>(items: readonly T[], sort: ExploreSort): T[] {
  const out = [...items];
  if (sort === 'price') {
    out.sort((a, b) => {
      const pa = a.priceCents ?? Number.POSITIVE_INFINITY;
      const pb = b.priceCents ?? Number.POSITIVE_INFINITY;
      return pa !== pb ? (pa < pb ? -1 : 1) : byRanking(a, b);
    });
  } else if (sort === 'rating') {
    out.sort((a, b) => (a.ratingPoints !== b.ratingPoints ? b.ratingPoints - a.ratingPoints : byRanking(a, b)));
  } else {
    out.sort(byRanking);
  }
  return out;
}
