import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTERS, activeFilterCount, explorePath, exploreQuery, parseExploreParams, sortExplore, type ExploreItem } from './explore';

const TODAY = '2026-12-14';

describe('parseExploreParams', () => {
  it('without parameters: everything, ranking order, hourly prices, any date', () => {
    expect(parseExploreParams({}, TODAY)).toEqual(DEFAULT_FILTERS);
    expect(DEFAULT_FILTERS).toMatchObject({ q: '', kind: 'all', type: null, zone: null, cap: null, rate: 'hour', max: null, date: null, busy: false, sort: 'default', view: 'list', page: 1 });
  });

  it('reads every filter', () => {
    expect(
      parseExploreParams(
        { q: '  rooftop  ', kind: 'location', type: 'rooftop-o-terraza', zone: 'wynwood', cap: '25', rate: 'day', max: '1200', date: '2026-12-20', busy: '1', sort: 'price', page: '2' },
        TODAY,
      ),
    ).toEqual({ q: 'rooftop', kind: 'location', type: 'rooftop-o-terraza', zone: 'wynwood', cap: 25, rate: 'day', max: 1200, date: '2026-12-20', busy: true, sort: 'price', view: 'list', page: 2 });
  });

  it('ignores what is invalid instead of failing', () => {
    const f = parseExploreParams(
      { kind: 'boat', type: 'DROP TABLE', zone: 'x y', cap: '-3', rate: 'week', max: 'abc', date: '2026-12-01', sort: 'random', page: '0' },
      TODAY,
    );
    expect(f).toEqual(DEFAULT_FILTERS);
  });

  it('takes the first value when a parameter repeats, and caps the search text', () => {
    expect(parseExploreParams({ zone: ['brickell', 'doral'] }, TODAY).zone).toBe('brickell');
    expect(parseExploreParams({ q: 'a'.repeat(300) }, TODAY).q).toHaveLength(80);
  });

  it('busy only means something with a date', () => {
    expect(parseExploreParams({ busy: '1' }, TODAY).busy).toBe(false);
  });
});

describe('exploreQuery', () => {
  it('writes only what differs from the defaults', () => {
    expect(exploreQuery(DEFAULT_FILTERS)).toBe('');
    expect(exploreQuery({ ...DEFAULT_FILTERS, zone: 'wynwood', sort: 'price' })).toBe('?zone=wynwood&sort=price');
  });

  it('changing a filter goes back to page 1; changing only the page keeps the rest', () => {
    const f = { ...DEFAULT_FILTERS, zone: 'wynwood', page: 3 };
    expect(exploreQuery(f, { cap: 25 })).toBe('?zone=wynwood&cap=25');
    expect(exploreQuery(f, { page: 4 })).toBe('?zone=wynwood&page=4');
  });

  it('removing the date also removes "show busy ones"', () => {
    const f = { ...DEFAULT_FILTERS, date: '2026-12-20', busy: true };
    expect(exploreQuery(f)).toBe('?date=2026-12-20&busy=1');
    expect(exploreQuery(f, { date: null })).toBe('');
  });

  it('round-trips through parseExploreParams', () => {
    const f = { ...DEFAULT_FILTERS, q: 'loft & co', kind: 'service' as const, rate: 'day' as const, max: 600, date: '2026-12-31' };
    const params = Object.fromEntries(new URLSearchParams(exploreQuery(f)));
    expect(parseExploreParams(params, TODAY)).toEqual(f);
  });
});

describe('activeFilterCount', () => {
  it('counts the filters, not the order, the page or the rate', () => {
    expect(activeFilterCount(DEFAULT_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_FILTERS, sort: 'price', page: 2, rate: 'day' })).toBe(0);
    expect(activeFilterCount({ ...DEFAULT_FILTERS, q: 'x', zone: 'doral', cap: 25, max: 150, date: TODAY, busy: true })).toBe(6);
  });
});

describe('sortExplore', () => {
  const item = (id: string, score: number | null, priceCents: number | null, ratingPoints = 36, daysAgo = 10): ExploreItem => ({
    id,
    score,
    priceCents,
    ratingPoints,
    publishedAt: new Date(Date.UTC(2026, 11, 14 - daysAgo)),
  });

  it('default: ranking, then the most recent; without ranking yet, last', () => {
    const items = [item('a', 40, 100), item('b', null, 100), item('c', 56, 100), item('d', 40, 100, 36, 2)];
    expect(sortExplore(items, 'default').map((i) => i.id)).toEqual(['c', 'd', 'a', 'b']);
  });

  it('price: lowest first, ties broken by the ranking, no price last', () => {
    const items = [item('a', 40, 20000), item('b', 56, 15000), item('c', 50, 20000), item('d', 99, null)];
    expect(sortExplore(items, 'price').map((i) => i.id)).toEqual(['b', 'c', 'a', 'd']);
  });

  it('rating: best adjusted rating first, ties broken by the ranking', () => {
    const items = [item('a', 40, 100, 36), item('b', 56, 100, 36), item('c', 10, 100, 38.5)];
    expect(sortExplore(items, 'rating').map((i) => i.id)).toEqual(['c', 'b', 'a']);
  });

  it('does not change the input', () => {
    const items = [item('a', 1, 1), item('b', 2, 1)];
    sortExplore(items, 'default');
    expect(items.map((i) => i.id)).toEqual(['a', 'b']);
  });
});

describe('view', () => {
  it('list by default; map travels in the URL', () => {
    expect(DEFAULT_FILTERS.view).toBe('list');
    expect(parseExploreParams({ view: 'map' }, TODAY).view).toBe('map');
    expect(parseExploreParams({ view: 'globe' }, TODAY).view).toBe('list');
    expect(exploreQuery({ ...DEFAULT_FILTERS, view: 'map', page: 2 })).toBe('?view=map&page=2');
  });

  it('is not a filter', () => {
    expect(activeFilterCount({ ...DEFAULT_FILTERS, view: 'map' })).toBe(0);
  });
});

describe('explorePath', () => {
  const slugs: Record<string, string> = { 'rooftop-o-terraza': 'rooftops-y-terrazas', catering: 'catering' };
  const slugOf = (key: string) => slugs[key] ?? null;

  it('without a type, Explore; with a type, its category page without ?type', () => {
    expect(explorePath(DEFAULT_FILTERS, {}, slugOf)).toBe('/explore');
    expect(explorePath(DEFAULT_FILTERS, { type: 'rooftop-o-terraza' }, slugOf)).toBe('/miami/rooftops-y-terrazas');
    expect(explorePath({ ...DEFAULT_FILTERS, type: 'catering', zone: 'doral' }, { cap: 25 }, slugOf)).toBe('/miami/catering?zone=doral&cap=25');
  });

  it('leaving a category keeps the other filters and goes back to page 1', () => {
    const f = { ...DEFAULT_FILTERS, type: 'catering', zone: 'doral', page: 3 };
    expect(explorePath(f, { type: null }, slugOf)).toBe('/explore?zone=doral');
    expect(explorePath(f, { type: 'rooftop-o-terraza' }, slugOf)).toBe('/miami/rooftops-y-terrazas?zone=doral');
    expect(explorePath(f, { page: 4 }, slugOf)).toBe('/miami/catering?zone=doral&page=4');
  });

  it('a type without a page (inactive or unknown) stays as a parameter of Explore', () => {
    expect(explorePath(DEFAULT_FILTERS, { type: 'old-type' }, slugOf)).toBe('/explore?type=old-type');
  });
});
