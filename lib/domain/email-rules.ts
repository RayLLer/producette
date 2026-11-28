/**
 * Pure email rules (no Resend, no database). lib/server/email.ts and the email_outbox job
 * use them; docs/emails.md explains the behaviour.
 */

export type EmailLocale = 'es' | 'en';

/**
 * Outside production only recipients on EMAIL_ALLOWLIST are sent to (Resend Free has
 * 100 emails/day shared by every environment). Entries are separated by commas, semicolons
 * or spaces and can be:
 *   - an exact address: `you@example.com` (also allows its "+tag" aliases, which the seed
 *     uses for test users: `you+cliente1@example.com`);
 *   - a whole domain: `@producette.com`.
 * An empty or missing list allows nobody.
 */
export function isAllowedRecipient(email: string, allowlist: string | undefined): boolean {
  const recipient = email.trim().toLowerCase();
  const at = recipient.lastIndexOf('@');
  if (at <= 0) return false;
  const local = recipient.slice(0, at);
  const domain = recipient.slice(at + 1);
  const withoutTag = `${local.split('+')[0]}@${domain}`;

  const entries = (allowlist ?? '')
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  return entries.some((entry) =>
    entry.startsWith('@') ? domain === entry.slice(1) : entry === recipient || entry === withoutTag,
  );
}

/**
 * Whether a failed Resend call should be retried with the same idempotency key.
 * Retry: rate limits and quota (429), server errors (5xx), network failures (no status) and
 * a concurrent request with the same key (409 concurrent_idempotent_requests).
 * Never retry validation or configuration errors: they would fail the same way.
 */
export function isRetryableEmailError(statusCode: number | null, name: string): boolean {
  if (statusCode === null) return true;
  if (statusCode === 429 || statusCode >= 500) return true;
  return name === 'concurrent_idempotent_requests';
}

/** After this many attempts an outbox email is marked failed and shown for manual review. */
export const EMAIL_MAX_ATTEMPTS = 8;

/** Wait before the next attempt: 1, 2, 4 … minutes, at most 1 hour. `attempt` starts at 1. */
export function emailRetryDelayMs(attempt: number): number {
  const minutes = Math.min(2 ** (attempt - 1), 60);
  return minutes * 60_000;
}

/**
 * Language stored in the user metadata at sign-up (accounts.preferred_locale and the Auth
 * email templates read it): the site's NEXT_LOCALE cookie, else the first supported browser
 * language, else Spanish.
 */
export function pickSignupLocale(
  cookieLocale: string | null | undefined,
  browserLanguages: readonly string[],
): EmailLocale {
  if (cookieLocale === 'es' || cookieLocale === 'en') return cookieLocale;
  for (const lang of browserLanguages) {
    const base = lang.toLowerCase().split('-')[0];
    if (base === 'es' || base === 'en') return base;
  }
  return 'es';
}
