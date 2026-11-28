export const AUTH_ERROR_REASONS = [
  'link_expired',
  'rate_limited',
  'missing_token',
  'oauth_failed',
  'unknown',
] as const;
export type AuthErrorReason = (typeof AUTH_ERROR_REASONS)[number];

// Maps Supabase Auth error codes to the reasons the UI knows how to explain.
export function authErrorReason(code: string | null | undefined): AuthErrorReason {
  switch (code) {
    case 'otp_expired':
    case 'flow_state_expired':
    case 'flow_state_not_found':
      return 'link_expired';
    case 'over_email_send_rate_limit':
      return 'rate_limited';
    default:
      return 'unknown';
  }
}

// The reason arrives in the URL, so anything unexpected becomes 'unknown'.
export function parseAuthErrorReason(value: string | null | undefined): AuthErrorReason {
  return AUTH_ERROR_REASONS.find((r) => r === value) ?? 'unknown';
}

export type AuthFormErrorKey =
  | 'invalidCredentials'
  | 'emailNotConfirmed'
  | 'weakPassword'
  | 'samePassword'
  | 'rateLimited'
  | 'generic';

/**
 * Supabase Auth error codes shown by the account forms, as keys of messages/*.json →
 * Auth.formErrors. Supabase's own English text is never shown.
 */
export function authFormErrorKey(code: string | null | undefined): AuthFormErrorKey {
  switch (code) {
    case 'invalid_credentials':
      return 'invalidCredentials';
    case 'email_not_confirmed':
      return 'emailNotConfirmed';
    case 'weak_password':
      return 'weakPassword';
    case 'same_password':
      return 'samePassword';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'rateLimited';
    default:
      return 'generic';
  }
}

/**
 * Old English pages of the template, now under /es and /en (N1). Links already sent by email,
 * the recovery template and bookmarks still point to /auth/*: the proxy redirects them.
 * Server routes (/auth/confirm, /auth/callback, /auth/continue) are not pages and stay.
 */
const LEGACY_AUTH_PAGES: Readonly<Record<string, string>> = {
  '/auth/login': '/login',
  '/auth/sign-up': '/sign-up',
  '/auth/sign-up-success': '/sign-up/success',
  '/auth/forgot-password': '/forgot-password',
  '/auth/update-password': '/update-password',
  '/auth/error': '/auth-error',
};

export function legacyAuthPath(pathname: string): string | null {
  return LEGACY_AUTH_PAGES[pathname] ?? null;
}

/** Language of a request without a locale in the URL: NEXT_LOCALE cookie, Accept-Language, Spanish. */
export function localeFrom(cookieLocale: string | null | undefined, acceptLanguage: string | null | undefined): 'es' | 'en' {
  if (cookieLocale === 'es' || cookieLocale === 'en') return cookieLocale;
  const languages = (acceptLanguage ?? '')
    .split(',')
    .map((part) => part.split(';')[0]!.trim().toLowerCase().split('-')[0])
    .filter(Boolean);
  for (const lang of languages) {
    if (lang === 'es' || lang === 'en') return lang;
  }
  return 'es';
}
