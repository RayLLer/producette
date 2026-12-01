/**
 * Host's own link (alcance 62 and 426, decision of 2026-11-29). A person who signs up from a
 * Host's link is tied to that Host (accounts.referred_by_host_id) and their bookings with that
 * Host use the referral rate (lib/domain/fees.ts). Rules:
 * - the link is valid for 30 days between the click and the sign-up;
 * - the last link opened before signing up wins;
 * - only new accounts: the click must come before the account exists, and it is applied once,
 *   on the first onboarding. It never changes afterwards.
 */

export const REFERRAL_WINDOW_DAYS = 30;
export const REFERRAL_COOKIE = 'producette_ref';
export const REFERRAL_COOKIE_MAX_AGE = REFERRAL_WINDOW_DAYS * 24 * 60 * 60; // seconds

const DAY_MS = 24 * 60 * 60 * 1000;
const CODE = /^[a-z0-9]{8,16}$/;
// No i, l, o, 0 or 1: the code is read aloud and copied by hand from Instagram or WhatsApp.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const CODE_LENGTH = 10;

export interface ReferralClick {
  code: string;
  clickedAt: Date;
}

export function isReferralCode(value: unknown): value is string {
  return typeof value === 'string' && CODE.test(value);
}

/** New code from random bytes (crypto on the server). Not a secret: a tiny modulo bias is fine. */
export function referralCodeFrom(bytes: Uint8Array): string {
  if (bytes.length < CODE_LENGTH) throw new Error('not_enough_random_bytes');
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += ALPHABET[bytes[i]! % ALPHABET.length];
  return code;
}

export function encodeReferralCookie(click: ReferralClick): string {
  return `${click.code}.${click.clickedAt.getTime()}`;
}

export function parseReferralCookie(value: string | undefined | null): ReferralClick | null {
  if (!value) return null;
  const [code, ms, ...rest] = value.split('.');
  if (rest.length > 0 || !isReferralCode(code) || !ms || !/^\d{1,15}$/.test(ms)) return null;
  return { code, clickedAt: new Date(Number(ms)) };
}

/** Code of the Host the new account belongs to, or null. */
export function pickReferral(input: {
  clicks: ReferralClick[];
  accountCreatedAt: Date;
  firstOnboarding: boolean;
  alreadyReferred: boolean;
}): string | null {
  if (!input.firstOnboarding || input.alreadyReferred) return null;
  const created = input.accountCreatedAt.getTime();
  const valid = input.clicks.filter((c) => {
    const at = c.clickedAt.getTime();
    return isReferralCode(c.code) && at <= created && created - at <= REFERRAL_WINDOW_DAYS * DAY_MS;
  });
  if (valid.length === 0) return null;
  return valid.reduce((last, c) => (c.clickedAt > last.clickedAt ? c : last)).code;
}
