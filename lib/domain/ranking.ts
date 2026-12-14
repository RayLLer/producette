/**
 * Ranking: default order of Explore and the category pages (alcance 79–88; decisions of
 * 2026-12-14 in section 5). A score from negative to 100, recalculated every night by the
 * `rank-listings` job and stored per listing.
 *
 * - Per listing: the Host components (rating, 24 h response, completed bookings, cancellations,
 *   no-shows) are shared by all the Host's listings; completeness and the new-listing bonus are
 *   each listing's own.
 * - The weights are a starting point to tune with real data (alcance 88): change them here.
 * - Components from stages not built yet (reviews N11, requests N6, bookings N8–N10) arrive as
 *   zero/null and are filled in by those stages.
 */

export const RANKING_WEIGHTS = {
  rating: 40,
  response: 20,
  bookings: 20,
  completeness: 10,
  newBonus: 10,
  perHostCancellation: -15,
  perNoShow: -20,
} as const;

/** Bayesian adjusted average: m virtual reviews at the platform mean. */
export const BAYESIAN_M = 5;
/** Platform mean while there are no reviews yet. */
export const DEFAULT_PLATFORM_MEAN = 4.5;
export const MAX_STARS = 5;

/** Completed bookings in 12 months that give the full bookings component. */
export const BOOKINGS_FOR_FULL_SCORE = 10;
export const NEW_LISTING_BONUS_DAYS = 30;
/** Windows for the stages that fill them (N8–N10). */
export const BOOKINGS_WINDOW_MONTHS = 12;
export const PENALTY_WINDOW_MONTHS = 6;

/** Extras of a complete listing: 2 points each, 10 in total. */
export const COMPLETENESS_MIN_PHOTOS = 8;
export const COMPLETENESS_MIN_FEATURES = 3;
const COMPLETENESS_EXTRAS = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

export function adjustedRating(input: { starsSum: number; reviewCount: number; platformMean: number }): number {
  return (input.starsSum + BAYESIAN_M * input.platformMean) / (input.reviewCount + BAYESIAN_M);
}

function filled(text: string | null | undefined): boolean {
  return typeof text === 'string' && text.trim().length > 0;
}

/** Title and description written in both Spanish and English. */
export function hasBothLanguages(t: {
  titleEs: string | null;
  titleEn: string | null;
  descriptionEs: string | null;
  descriptionEn: string | null;
}): boolean {
  return filled(t.titleEs) && filled(t.titleEn) && filled(t.descriptionEs) && filled(t.descriptionEn);
}

export interface ListingCompleteness {
  /** Photos visible on the public listing (approved). */
  approvedPhotos: number;
  bothLanguages: boolean;
  hasRules: boolean;
  /** Included items and equipment chosen from the catalog. */
  featureCount: number;
  hasDailyPrice: boolean;
}

/** 0 to 10: 2 points for each extra beyond the minimum to publish. */
export function completenessPoints(c: ListingCompleteness): number {
  const extras = [
    c.approvedPhotos >= COMPLETENESS_MIN_PHOTOS,
    c.bothLanguages,
    c.hasRules,
    c.featureCount >= COMPLETENESS_MIN_FEATURES,
    c.hasDailyPrice,
  ].filter(Boolean).length;
  return (extras * RANKING_WEIGHTS.completeness) / COMPLETENESS_EXTRAS;
}

/** During the first 30 days after the listing's first approval. */
export function isNewListing(publishedAt: Date | null, now: Date): boolean {
  if (!publishedAt) return false;
  return now.getTime() - publishedAt.getTime() < NEW_LISTING_BONUS_DAYS * DAY_MS;
}

export interface HostRankingInput {
  starsSum: number;
  reviewCount: number;
  /** Share of requests answered within 24 h; null while the Host has had none (counts as 0). */
  responseRate: number | null;
  completedBookings12m: number;
  hostCancellations6m: number;
  noShows6m: number;
}

export interface RankingInput {
  host: HostRankingInput;
  listing: { completeness: ListingCompleteness; publishedAt: Date | null };
  platformMean: number;
  now: Date;
}

export interface RankingBreakdown {
  rating: number;
  response: number;
  bookings: number;
  completeness: number;
  newBonus: number;
  cancellations: number;
  noShows: number;
  total: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export function rankingScore(input: RankingInput): RankingBreakdown {
  const { host, listing } = input;
  const raw = {
    rating: (RANKING_WEIGHTS.rating * adjustedRating({ ...host, platformMean: input.platformMean })) / MAX_STARS,
    response: RANKING_WEIGHTS.response * clamp01(host.responseRate ?? 0),
    bookings: RANKING_WEIGHTS.bookings * Math.min(host.completedBookings12m / BOOKINGS_FOR_FULL_SCORE, 1),
    completeness: completenessPoints(listing.completeness),
    newBonus: isNewListing(listing.publishedAt, input.now) ? RANKING_WEIGHTS.newBonus : 0,
    cancellations: RANKING_WEIGHTS.perHostCancellation * host.hostCancellations6m + 0, // + 0 avoids -0
    noShows: RANKING_WEIGHTS.perNoShow * host.noShows6m + 0,
  };
  const total = Object.values(raw).reduce((sum, n) => sum + n, 0);
  return {
    rating: round2(raw.rating),
    response: round2(raw.response),
    bookings: round2(raw.bookings),
    completeness: round2(raw.completeness),
    newBonus: raw.newBonus,
    cancellations: raw.cancellations,
    noShows: raw.noShows,
    total: round2(total),
  };
}

/** Highest score first; ties go to the most recently published, then by id (stable order). */
export function compareRanked(
  a: { id: string; score: number; publishedAt: Date | null },
  b: { id: string; score: number; publishedAt: Date | null },
): number {
  if (a.score !== b.score) return b.score - a.score;
  const pa = a.publishedAt?.getTime() ?? 0;
  const pb = b.publishedAt?.getTime() ?? 0;
  if (pa !== pb) return pb - pa;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
