/**
 * "Presentación" of a profile (prototype: "Los Hosts responden más rápido cuando saben quién
 * eres"). Written by the person, shown in its original language (alcance 312). The 500
 * character limit is a technical choice, not a business rule.
 */
export const BIO_MAX = 500;

export type BioResult = { ok: true; value: string | null } | { ok: false; error: 'bioTooLong' | 'bioInvalid' };

export function normalizeBio(raw: string): BioResult {
  // Control characters other than line breaks and tabs are rejected.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw)) return { ok: false, error: 'bioInvalid' };
  const value = raw
    .replace(/\r\n?/g, '\n')
    .trim()
    .replace(/\n{3,}/g, '\n\n');
  if (value.length === 0) return { ok: true, value: null };
  if ([...value].length > BIO_MAX) return { ok: false, error: 'bioTooLong' };
  return { ok: true, value };
}
