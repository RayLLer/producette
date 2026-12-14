import { z } from 'zod';
import type { LatLng } from './approximate-area';
import { FOUNDER_LIMIT } from './account-display';
import { isValidBuffer } from './availability';

/**
 * Listings (N3; alcance 64-74, decisions of 2026-12-01 in section 5). Pure rules: prices in
 * cents, bilingual texts (primary language required, the other optional), limits, the Miami
 * area of the map pin, and what is missing before a listing can be sent to review.
 */

export const LISTING_STATUSES = ['draft', 'in_review', 'published', 'paused', 'rejected'] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const MIN_PHOTOS = 5; // decision of 2026-12-01
export const MAX_PRICE_CENTS = 10_000_000; // $100,000: a typo guard, not a business rule

// ── Money ────────────────────────────────────────────────────────────────────

/** "150", "150.5", "$1,500.00" → cents. Null when it is not a valid amount. */
export function dollarsToCents(input: string): number | null {
  const clean = input.trim().replace(/^\$/, '').replace(/,/g, '').trim();
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(clean)) return null;
  const [whole, frac = ''] = clean.split('.');
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return cents > 0 && cents <= MAX_PRICE_CENTS ? cents : cents === 0 ? 0 : null;
}

/** Cents → what the form shows ("150", "150.50"). */
export function centsToDollarsInput(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return '';
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

// ── Map pin ──────────────────────────────────────────────────────────────────

/** South Florida box (Miami-Dade, Broward and the Keys' start): where a pin can be. */
const MIAMI_AREA = { minLat: 24.9, maxLat: 26.4, minLng: -80.9, maxLng: -79.9 };

export function isInMiamiArea(p: LatLng): boolean {
  return p.lat >= MIAMI_AREA.minLat && p.lat <= MIAMI_AREA.maxLat && p.lng >= MIAMI_AREA.minLng && p.lng <= MIAMI_AREA.maxLng;
}

// ── Form input ───────────────────────────────────────────────────────────────

const optionalText = (max: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v ?? '').trim())
    .pipe(z.string().max(max, { error: 'textTooLong' }))
    .transform((v) => (v === '' ? null : v));

const price = (required: boolean) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      const raw = (v ?? '').trim();
      if (raw === '') {
        if (required) ctx.addIssue({ code: 'custom', message: 'priceRequired' });
        return null;
      }
      const cents = dollarsToCents(raw);
      if (cents === null || cents === 0) {
        ctx.addIssue({ code: 'custom', message: 'priceInvalid' });
        return null;
      }
      return cents;
    });

const optionalPrice = z
  .string()
  .optional()
  .transform((v, ctx) => {
    const raw = (v ?? '').trim();
    if (raw === '') return null;
    const cents = dollarsToCents(raw);
    if (cents === null) {
      ctx.addIssue({ code: 'custom', message: 'priceInvalid' });
      return null;
    }
    return cents;
  });

const intInRange = (min: number, max: number, error: string, required: boolean) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      const raw = (v ?? '').trim();
      if (raw === '') {
        if (required) ctx.addIssue({ code: 'custom', message: error });
        return null;
      }
      const n = Number(raw);
      if (!/^\d+$/.test(raw) || n < min || n > max) {
        ctx.addIssue({ code: 'custom', message: error });
        return null;
      }
      return n;
    });

const checkbox = z
  .literal('on')
  .optional()
  .transform((v) => v === 'on');

/**
 * The listing form (draft). Saving a draft only needs the title in the primary language and
 * valid values in whatever is filled; missingForReview() says what is still needed to submit.
 */
export const ListingDraftInput = z
  .object({
    primaryLocale: z.enum(['es', 'en']),
    titleEs: optionalText(80),
    titleEn: optionalText(80),
    descriptionEs: optionalText(4000),
    descriptionEn: optionalText(4000),
    rulesEs: optionalText(2000),
    rulesEn: optionalText(2000),
    extrasEs: optionalText(500),
    extrasEn: optionalText(500),
    parkingEs: optionalText(200),
    parkingEn: optionalText(200),
    loadingAccessEs: optionalText(200),
    loadingAccessEn: optionalText(200),
    hourlyPrice: price(true),
    minHours: intInRange(1, 24, 'minHoursInvalid', true),
    dailyPrice: optionalPrice,
    overtimePrice: optionalPrice,
    cleaningFee: optionalPrice,
    capacity: intInRange(1, 5000, 'capacityInvalid', false),
    instantBook: checkbox,
    hasFilmingPermits: checkbox,
    requiresCoi: checkbox,
    // Time between bookings (N4): 0–8 h in 30-minute steps; missing = keep 0.
    bufferMinutes: z
      .string()
      .optional()
      .transform((v, ctx) => {
        const n = Number((v ?? '0').trim() || '0');
        if (!isValidBuffer(n)) ctx.addIssue({ code: 'custom', message: 'bufferInvalid' });
        return n;
      }),
  })
  .superRefine((d, ctx) => {
    const title = d.primaryLocale === 'es' ? d.titleEs : d.titleEn;
    if (!title) ctx.addIssue({ code: 'custom', path: [d.primaryLocale === 'es' ? 'titleEs' : 'titleEn'], message: 'titleRequired' });
  })
  .transform(({ hourlyPrice, dailyPrice, overtimePrice, cleaningFee, ...rest }) => ({
    ...rest,
    hourlyPriceCents: hourlyPrice,
    dailyPriceCents: dailyPrice,
    overtimeHourlyCents: overtimePrice,
    cleaningFeeCents: cleaningFee,
  }));
export type ListingDraft = z.output<typeof ListingDraftInput>;

// ── Ready for review ─────────────────────────────────────────────────────────

export interface ListingForReview {
  kind: 'location' | 'service';
  primaryLocale: 'es' | 'en';
  titleEs: string | null;
  titleEn: string | null;
  descriptionEs: string | null;
  descriptionEn: string | null;
  hourlyPriceCents: number | null;
  minHours: number | null;
  capacity: number | null;
  zoneKey: string | null;
  hasExactLocation: boolean;
  serviceZoneCount: number;
  coversAllMiami: boolean;
  photoCount: number;
  /** At least one range of weekly hours (N4): without hours nothing can be booked. */
  hasWeeklyHours: boolean;
  /** Stripe Identity verified (alcance 247: before publishing). */
  identityVerified: boolean;
  /** The Host's Stripe payout account exists (plan N3: "la cuenta de cobro creada"). */
  hasPayoutAccount: boolean;
}

export type MissingItem =
  | 'title'
  | 'description'
  | 'price'
  | 'minHours'
  | 'capacity'
  | 'zone'
  | 'location'
  | 'serviceZones'
  | 'hours'
  | 'photos'
  | 'identity'
  | 'payouts';

/**
 * What a listing still needs before it can be sent to review: first the listing itself, in the
 * order of the form, then the Host's account (verified identity and payout account).
 * Locations: capacity, zone and exact location (map pin). Services: the zones they cover or all
 * of Miami (2026-12-01). The ownership declaration is signed in the submit step itself.
 */
export function missingForReview(l: ListingForReview): MissingItem[] {
  const es = l.primaryLocale === 'es';
  const missing: MissingItem[] = [];
  if (!(es ? l.titleEs : l.titleEn)) missing.push('title');
  if (!(es ? l.descriptionEs : l.descriptionEn)) missing.push('description');
  if (!l.hourlyPriceCents) missing.push('price');
  if (!l.minHours) missing.push('minHours');
  if (l.kind === 'location') {
    if (!l.capacity) missing.push('capacity');
    if (!l.zoneKey) missing.push('zone');
    if (!l.hasExactLocation) missing.push('location');
  } else if (!l.coversAllMiami && l.serviceZoneCount === 0) {
    missing.push('serviceZones');
  }
  if (!l.hasWeeklyHours) missing.push('hours');
  if (l.photoCount < MIN_PHOTOS) missing.push('photos');
  if (!l.identityVerified) missing.push('identity');
  if (!l.hasPayoutAccount) missing.push('payouts');
  return missing;
}

/** Declaration of ownership or authorization to rent (alcance 69): locations only. */
export function needsOwnershipDeclaration(kind: 'location' | 'service'): boolean {
  return kind === 'location';
}

// ── Status changes ───────────────────────────────────────────────────────────

/**
 * submit (Host): draft or rejected → in_review. approve / reject (admin or soporte, with a
 * reason): in_review → published / rejected. pause / resume (Host, no review, 2026-12-13):
 * published ↔ paused. Editing a published listing is N3 part 4b.
 */
export type ListingAction = 'submit' | 'approve' | 'reject' | 'pause' | 'resume';

const FROM: Record<ListingAction, readonly ListingStatus[]> = {
  submit: ['draft', 'rejected'],
  approve: ['in_review'],
  reject: ['in_review'],
  pause: ['published'],
  resume: ['paused'],
};

const TO: Record<ListingAction, ListingStatus> = {
  submit: 'in_review',
  approve: 'published',
  reject: 'rejected',
  pause: 'paused',
  resume: 'published',
};

export function canChangeStatus(status: ListingStatus, action: ListingAction): boolean {
  return FROM[action].includes(status);
}

export function nextStatus(action: ListingAction): ListingStatus {
  return TO[action];
}

// ── Founders ─────────────────────────────────────────────────────────────────

/**
 * Founder number given when a Host's listing is approved (decision of 2026-12-01: on the first
 * approval, one counter for all Hosts). Null when the Host already has one or the 100 are taken.
 * Numbers continue after the highest one assigned. Founders keep their number for life.
 */
export function founderNumberFor(input: { current: number | null; assigned: number; highest: number | null }): number | null {
  if (input.current !== null) return null;
  if (input.assigned >= FOUNDER_LIMIT) return null; // alcance 257: the first 100 Hosts to publish
  return (input.highest ?? 0) + 1;
}
