/**
 * Common onboarding after sign-up with email or Google (alcance lines 55-56 and 249).
 * Decisions of 2026-11-28 (docs/onboarding.md):
 * - The user accepts Términos and Privacidad and confirms they are 18 or older. Each
 *   acceptance is stored with its version, date, time and IP (table legal_acceptances).
 * - When a version below changes, every user must accept the new one before continuing.
 * - The onboarding also asks for the display name of the Client profile.
 */

/**
 * Versions in force. To publish a new Términos or Privacidad text: replace the page content
 * (messages/*.json → Legal) and set its version here to the publication date. Everyone is
 * then asked to accept it again on their next visit.
 */
export const LEGAL_VERSIONS = {
  terms: '2026-11-28',
  privacy: '2026-11-28',
  /** "I am 18 or older": only changes if the wording of the statement changes. */
  adult: '1',
} as const;

export type LegalDocument = keyof typeof LEGAL_VERSIONS;
export type LegalVersions = Readonly<Record<LegalDocument, string>>;

export const DISPLAY_NAME_MAX = 60;

const DOCUMENTS = Object.keys(LEGAL_VERSIONS) as LegalDocument[];

/** Documents whose version in force the user has not accepted yet, in a stable order. */
export function missingAcceptances(
  accepted: readonly { document: string; version: string }[],
  current: LegalVersions = LEGAL_VERSIONS,
): LegalDocument[] {
  return DOCUMENTS.filter(
    (doc) => !accepted.some((a) => a.document === doc && a.version === current[doc]),
  );
}

export function onboardingComplete(
  state: { accepted: readonly { document: string; version: string }[]; displayName: string | null },
  current: LegalVersions = LEGAL_VERSIONS,
): boolean {
  return missingAcceptances(state.accepted, current).length === 0 && normalizeDisplayName(state.displayName) !== null;
}

/** Trimmed name with single spaces, 1 to 60 characters, no control characters; else null. */
export function normalizeDisplayName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  if (/[\u0000-\u001f\u007f]/.test(raw)) return null;
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length === 0 || [...name].length > DISPLAY_NAME_MAX) return null;
  return name;
}
