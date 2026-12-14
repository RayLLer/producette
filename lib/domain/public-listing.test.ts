import { describe, expect, it } from 'vitest';
import {
  bookableRanges,
  daysWithFreeTime,
  listingIdFrom,
  listingSegment,
  listingTextLocale,
  localizedText,
  minBookingMinutes,
  publicDateWindow,
  rangesStartingOn,
  slugify,
} from './public-listing';
import { wallClockToInstant } from './time-zone';

const at = (date: string, hh: number, mm = 0) => wallClockToInstant(date, hh * 60 + mm);
const range = (date: string, from: number, to: number, toDate = date) => ({ start: at(date, from), end: at(toDate, to) });

describe('listingTextLocale', () => {
  const bilingual = { primaryLocale: 'es' as const, titleEs: 'Loft', titleEn: 'Loft', descriptionEs: 'Amplio', descriptionEn: 'Large' };

  it("shows the viewer's language when the listing has it", () => {
    expect(listingTextLocale(bilingual, 'en')).toBe('en');
    expect(listingTextLocale(bilingual, 'es')).toBe('es');
  });

  it('otherwise the original language, without translating', () => {
    const onlyEs = { ...bilingual, titleEn: null, descriptionEn: null };
    expect(listingTextLocale(onlyEs, 'en')).toBe('es');
    const onlyEn = { primaryLocale: 'en' as const, titleEs: null, titleEn: 'Yacht', descriptionEs: null, descriptionEn: 'Bay tours' };
    expect(listingTextLocale(onlyEn, 'es')).toBe('en');
  });

  it('half a translation (title without description) does not count', () => {
    expect(listingTextLocale({ ...bilingual, descriptionEn: '  ' }, 'en')).toBe('es');
  });
});

describe('localizedText', () => {
  it('takes the chosen language and falls back to the other one', () => {
    expect(localizedText('Sin fiestas', 'No parties', 'en')).toBe('No parties');
    expect(localizedText('Sin fiestas', null, 'en')).toBe('Sin fiestas');
    expect(localizedText(null, '  ', 'es')).toBeNull();
  });
});

describe('minBookingMinutes', () => {
  it('is the minimum hours, or half an hour without one', () => {
    expect(minBookingMinutes(3)).toBe(180);
    expect(minBookingMinutes(null)).toBe(30);
  });
});

describe('bookableRanges', () => {
  const now = at('2026-12-14', 10, 10);

  it('starts at the next half hour from now and drops what is too short', () => {
    const free = [range('2026-12-14', 9, 13), range('2026-12-14', 14, 15), range('2026-12-15', 9, 18)];
    expect(bookableRanges(free, 120, now)).toEqual([
      { start: at('2026-12-14', 10, 30), end: at('2026-12-14', 13) },
      { start: at('2026-12-15', 9), end: at('2026-12-15', 18) },
    ]);
  });

  it('drops past ranges', () => {
    expect(bookableRanges([range('2026-12-13', 9, 18)], 30, now)).toEqual([]);
  });
});

describe('rangesStartingOn', () => {
  it('a range crossing midnight counts for the day it starts and, clipped, for the next one', () => {
    const night = range('2026-12-18', 18, 2, '2026-12-19');
    expect(rangesStartingOn('2026-12-18', [night], 60)).toEqual([night]);
    expect(rangesStartingOn('2026-12-19', [night], 60)).toEqual([{ start: at('2026-12-19', 0), end: at('2026-12-19', 2) }]);
  });

  it('the clipped part must still fit the minimum', () => {
    const night = range('2026-12-18', 18, 2, '2026-12-19');
    expect(rangesStartingOn('2026-12-19', [night], 180)).toEqual([]);
  });

  it('ignores other days', () => {
    expect(rangesStartingOn('2026-12-20', [range('2026-12-18', 9, 18)], 30)).toEqual([]);
  });
});

describe('daysWithFreeTime', () => {
  it('marks the days where a booking of the minimum length can start', () => {
    const free = [range('2026-12-15', 9, 10), range('2026-12-16', 9, 18), range('2026-12-18', 22, 3, '2026-12-19')];
    expect(daysWithFreeTime(['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'], free, 120)).toEqual(
      new Set(['2026-12-16', '2026-12-18', '2026-12-19']), // the night range leaves 00:00–03:00 on the 19th
    );
  });
});

describe('publicDateWindow', () => {
  const today = '2026-12-14';

  it('defaults to today and keeps a valid date within a year', () => {
    expect(publicDateWindow(undefined, today)).toBe('2026-12-14');
    expect(publicDateWindow('2027-03-02', today)).toBe('2027-03-02');
  });

  it('ignores past, far or malformed dates', () => {
    expect(publicDateWindow('2026-12-01', today)).toBe(today);
    expect(publicDateWindow('2028-01-01', today)).toBe(today);
    expect(publicDateWindow('2027-02-30', today)).toBe(today);
    expect(publicDateWindow('tomorrow', today)).toBe(today);
  });
});

describe('readable URLs', () => {
  const id = '4f009ecd-f053-4aeb-8a87-a551c9994480';

  it('slugify: lowercase, no accents, dashes, at most 60 characters on a word boundary', () => {
    expect(slugify('Loft luminoso en Wynwood')).toBe('loft-luminoso-en-wynwood');
    expect(slugify('  Ático   con piscina & vista ¡al mar!  ')).toBe('atico-con-piscina-vista-al-mar');
    expect(slugify('Ñandú Café 24/7')).toBe('nandu-cafe-24-7');
    const long = slugify('Estudio fotográfico enorme con ciclorama blanco y luz natural todo el día en Miami');
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long).toBe('estudio-fotografico-enorme-con-ciclorama-blanco-y-luz');
    expect(slugify('🙂 !!!')).toBe('');
  });

  it('listingSegment: slug, then the id; without a slug, only the id', () => {
    expect(listingSegment('Loft luminoso', id)).toBe(`loft-luminoso-${id}`);
    expect(listingSegment('!!!', id)).toBe(id);
  });

  it('listingIdFrom: reads the id at the end, with or without slug', () => {
    expect(listingIdFrom(`loft-luminoso-${id}`)).toBe(id);
    expect(listingIdFrom(id)).toBe(id);
    expect(listingIdFrom(id.toUpperCase())).toBe(id);
    expect(listingIdFrom('loft-luminoso')).toBeNull();
    expect(listingIdFrom(`loft${id}`)).toBeNull();
  });
});
