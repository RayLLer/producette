/**
 * Identity verification with Stripe Identity (alcance 15, 58, 247; decision of 2026-11-29,
 * docs/identidad.md). Once per person, before paying, getting paid, publishing a listing or
 * sending a quote. Producette stores only the status and the session id, never images.
 */

/** Same checks for Clients and Hosts. No SSN: it would exclude people without one. */
export const IDENTITY_DOCUMENT_OPTIONS = {
  allowed_types: ['driving_license', 'id_card', 'passport'],
  require_matching_selfie: true,
  require_live_capture: true,
  require_id_number: false,
} as const;

export type IdentityStatus = 'created' | 'requires_input' | 'processing' | 'verified' | 'canceled';

/** Status of our attempt row after a Stripe event; null when the event changes nothing. */
export function identityStatusFromEvent(type: string): Exclude<IdentityStatus, 'created'> | null {
  switch (type) {
    case 'identity.verification_session.verified':
      return 'verified';
    case 'identity.verification_session.requires_input':
      return 'requires_input';
    case 'identity.verification_session.processing':
      return 'processing';
    case 'identity.verification_session.canceled':
      return 'canceled';
    default:
      return null;
  }
}

/**
 * A new click on "Verify" reuses the open session (Stripe lets the person retry it) instead of
 * creating, and paying for, another one. A session being processed is waited for.
 */
export function shouldReuseSession(status: IdentityStatus): boolean {
  return status === 'created' || status === 'requires_input';
}

export type IdentityErrorKey =
  | 'documentExpired'
  | 'documentType'
  | 'selfie'
  | 'device'
  | 'declined'
  | 'abandoned'
  | 'underage'
  | 'generic';

/** Stripe's last_error.code as keys of messages/*.json → Identity.errors. */
export function identityErrorKey(code: string | null | undefined): IdentityErrorKey {
  switch (code) {
    case 'document_expired':
      return 'documentExpired';
    case 'document_type_not_supported':
    case 'country_not_supported':
      return 'documentType';
    case 'selfie_face_mismatch':
    case 'selfie_document_missing_photo':
    case 'selfie_unverified_other':
      return 'selfie';
    case 'device_not_supported':
      return 'device';
    case 'consent_declined':
      return 'declined';
    case 'abandoned':
      return 'abandoned';
    case 'under_supported_age':
      return 'underage';
    default:
      return 'generic';
  }
}
