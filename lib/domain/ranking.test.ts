import { describe, expect, it } from 'vitest';
import {
  BAYESIAN_M,
  DEFAULT_PLATFORM_MEAN,
  adjustedRating,
  compareRanked,
  completenessPoints,
  hasBothLanguages,
  isNewListing,
  rankingScore,
  type HostRankingInput,
  type ListingCompleteness,
} from './ranking';

const NOW = new Date('2026-12-14T08:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

const NO_HOST_HISTORY: HostRankingInput = {
  starsSum: 0,
  reviewCount: 0,
  responseRate: null,
  completedBookings12m: 0,
  hostCancellations6m: 0,
  noShows6m: 0,
};

const EMPTY_COMPLETENESS: ListingCompleteness = {
  approvedPhotos: 5,
  bothLanguages: false,
  hasRules: false,
  featureCount: 0,
  hasDailyPrice: false,
};

const FULL_COMPLETENESS: ListingCompleteness = {
  approvedPhotos: 8,
  bothLanguages: true,
  hasRules: true,
  featureCount: 3,
  hasDailyPrice: true,
};

describe('adjustedRating (Bayesian, m = 5)', () => {
  it('uses m = 5 and a 4.5 platform mean while there are no reviews', () => {
    expect(BAYESIAN_M).toBe(5);
    expect(DEFAULT_PLATFORM_MEAN).toBe(4.5);
  });

  it('without reviews equals the platform mean', () => {
    expect(adjustedRating({ starsSum: 0, reviewCount: 0, platformMean: 4.5 })).toBe(4.5);
    expect(adjustedRating({ starsSum: 0, reviewCount: 0, platformMean: 4.2 })).toBe(4.2);
  });

  it('(sum of stars + 5 × mean) / (reviews + 5)', () => {
    // one 5-star review: (5 + 22.5) / 6
    expect(adjustedRating({ starsSum: 5, reviewCount: 1, platformMean: 4.5 })).toBeCloseTo(27.5 / 6, 10);
  });

  it('a single 5-star review does not beat twenty reviews averaging 4.8', () => {
    const one = adjustedRating({ starsSum: 5, reviewCount: 1, platformMean: 4.5 });
    const twenty = adjustedRating({ starsSum: 96, reviewCount: 20, platformMean: 4.5 });
    expect(twenty).toBeGreaterThan(one);
  });

  it('moves toward the real average as reviews grow', () => {
    const few = adjustedRating({ starsSum: 3 * 3, reviewCount: 3, platformMean: 4.5 });
    const many = adjustedRating({ starsSum: 3 * 100, reviewCount: 100, platformMean: 4.5 });
    expect(many).toBeLessThan(few);
    expect(many).toBeGreaterThan(3);
  });
});

describe('hasBothLanguages', () => {
  const full = { titleEs: 'Loft', titleEn: 'Loft', descriptionEs: 'Amplio', descriptionEn: 'Large' };

  it('needs title and description in Spanish and English', () => {
    expect(hasBothLanguages(full)).toBe(true);
    expect(hasBothLanguages({ ...full, titleEn: null })).toBe(false);
    expect(hasBothLanguages({ ...full, descriptionEs: null })).toBe(false);
  });

  it('blank text does not count', () => {
    expect(hasBothLanguages({ ...full, descriptionEn: '   ' })).toBe(false);
  });
});

describe('completenessPoints (2 per extra, up to 10)', () => {
  it('is 0 for a listing with only the minimum', () => {
    expect(completenessPoints(EMPTY_COMPLETENESS)).toBe(0);
  });

  it('is 10 with the five extras', () => {
    expect(completenessPoints(FULL_COMPLETENESS)).toBe(10);
  });

  it('adds 2 per extra', () => {
    expect(completenessPoints({ ...EMPTY_COMPLETENESS, approvedPhotos: 8 })).toBe(2);
    expect(completenessPoints({ ...EMPTY_COMPLETENESS, bothLanguages: true })).toBe(2);
    expect(completenessPoints({ ...EMPTY_COMPLETENESS, hasRules: true })).toBe(2);
    expect(completenessPoints({ ...EMPTY_COMPLETENESS, featureCount: 3 })).toBe(2);
    expect(completenessPoints({ ...EMPTY_COMPLETENESS, hasDailyPrice: true })).toBe(2);
    expect(completenessPoints({ ...EMPTY_COMPLETENESS, hasRules: true, hasDailyPrice: true })).toBe(4);
  });

  it('needs 8 photos and 3 included items or equipment', () => {
    expect(completenessPoints({ ...EMPTY_COMPLETENESS, approvedPhotos: 7 })).toBe(0);
    expect(completenessPoints({ ...EMPTY_COMPLETENESS, featureCount: 2 })).toBe(0);
    expect(completenessPoints({ ...EMPTY_COMPLETENESS, approvedPhotos: 20, featureCount: 12 })).toBe(4);
  });
});

describe('isNewListing (bonus during the first 30 days)', () => {
  it('is new from its first approval until 30 days later', () => {
    expect(isNewListing(new Date(NOW.getTime() - 1 * DAY), NOW)).toBe(true);
    expect(isNewListing(new Date(NOW.getTime() - 30 * DAY + 1000), NOW)).toBe(true);
  });

  it('stops being new at 30 days', () => {
    expect(isNewListing(new Date(NOW.getTime() - 30 * DAY), NOW)).toBe(false);
    expect(isNewListing(new Date(NOW.getTime() - 90 * DAY), NOW)).toBe(false);
  });

  it('a listing never approved is not new', () => {
    expect(isNewListing(null, NOW)).toBe(false);
  });
});

describe('rankingScore', () => {
  const old = new Date(NOW.getTime() - 60 * DAY);

  it('a Host without history gets the platform mean in the rating component and 0 elsewhere', () => {
    const r = rankingScore({
      host: NO_HOST_HISTORY,
      listing: { completeness: EMPTY_COMPLETENESS, publishedAt: old },
      platformMean: 4.5,
      now: NOW,
    });
    expect(r).toEqual({
      rating: 36,
      response: 0,
      bookings: 0,
      completeness: 0,
      newBonus: 0,
      cancellations: 0,
      noShows: 0,
      total: 36,
    });
  });

  it('reaches 100 with everything at its maximum', () => {
    const r = rankingScore({
      host: { ...NO_HOST_HISTORY, starsSum: 5 * 1_000_000, reviewCount: 1_000_000, responseRate: 1, completedBookings12m: 10 },
      listing: { completeness: FULL_COMPLETENESS, publishedAt: new Date(NOW.getTime() - DAY) },
      platformMean: 5,
      now: NOW,
    });
    expect(r.total).toBe(100);
  });

  it('weights: 40 rating, 20 response, 20 bookings, 10 completeness, 10 new bonus', () => {
    const r = rankingScore({
      host: { ...NO_HOST_HISTORY, responseRate: 0.5, completedBookings12m: 4 },
      listing: { completeness: { ...EMPTY_COMPLETENESS, hasRules: true }, publishedAt: new Date(NOW.getTime() - DAY) },
      platformMean: 4,
      now: NOW,
    });
    expect(r.rating).toBe(32); // 40 × 4/5
    expect(r.response).toBe(10); // 20 × 0.5
    expect(r.bookings).toBe(8); // 20 × 4/10
    expect(r.completeness).toBe(2); // 10 × 2/10
    expect(r.newBonus).toBe(10);
    expect(r.total).toBe(62);
  });

  it('completed bookings count up to 10', () => {
    const r = rankingScore({
      host: { ...NO_HOST_HISTORY, completedBookings12m: 37 },
      listing: { completeness: EMPTY_COMPLETENESS, publishedAt: old },
      platformMean: 4.5,
      now: NOW,
    });
    expect(r.bookings).toBe(20);
  });

  it('response rate is kept between 0 and 1; no requests yet counts as 0', () => {
    const base = { listing: { completeness: EMPTY_COMPLETENESS, publishedAt: old }, platformMean: 4.5, now: NOW };
    expect(rankingScore({ ...base, host: { ...NO_HOST_HISTORY, responseRate: 1.4 } }).response).toBe(20);
    expect(rankingScore({ ...base, host: { ...NO_HOST_HISTORY, responseRate: -0.2 } }).response).toBe(0);
    expect(rankingScore({ ...base, host: { ...NO_HOST_HISTORY, responseRate: null } }).response).toBe(0);
  });

  it('subtracts 15 per Host cancellation and 20 per no-show, and can go negative', () => {
    const r = rankingScore({
      host: { ...NO_HOST_HISTORY, hostCancellations6m: 2, noShows6m: 1 },
      listing: { completeness: EMPTY_COMPLETENESS, publishedAt: old },
      platformMean: 4.5,
      now: NOW,
    });
    expect(r.cancellations).toBe(-30);
    expect(r.noShows).toBe(-20);
    expect(r.total).toBe(-14);
  });

  it('rounds the total to the hundredth', () => {
    const r = rankingScore({
      host: { ...NO_HOST_HISTORY, starsSum: 5, reviewCount: 1 },
      listing: { completeness: EMPTY_COMPLETENESS, publishedAt: old },
      platformMean: 4.5,
      now: NOW,
    });
    // 40 × (27.5/6)/5 = 36.666…
    expect(r.total).toBe(36.67);
  });
});

describe('compareRanked', () => {
  const at = (days: number) => new Date(NOW.getTime() - days * DAY);

  it('orders by score, then the most recently published, then by id', () => {
    const items = [
      { id: 'b', score: 50, publishedAt: at(10) },
      { id: 'a', score: 50, publishedAt: at(10) },
      { id: 'c', score: 50, publishedAt: at(2) },
      { id: 'd', score: 80, publishedAt: at(40) },
      { id: 'e', score: -5, publishedAt: at(1) },
    ];
    expect([...items].sort(compareRanked).map((i) => i.id)).toEqual(['d', 'c', 'a', 'b', 'e']);
  });
});
