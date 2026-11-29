import { describe, expect, it } from 'vitest';
import {
  IDENTITY_DOCUMENT_OPTIONS,
  identityErrorKey,
  identityStatusFromEvent,
  shouldReuseSession,
} from './identity';

describe('IDENTITY_DOCUMENT_OPTIONS (decisión del 29 de noviembre)', () => {
  it('documento + selfie + captura en vivo; licencia, documento nacional y pasaporte; sin SSN', () => {
    expect(IDENTITY_DOCUMENT_OPTIONS).toEqual({
      allowed_types: ['driving_license', 'id_card', 'passport'],
      require_matching_selfie: true,
      require_live_capture: true,
      require_id_number: false,
    });
  });
});

describe('identityStatusFromEvent', () => {
  it('eventos de la sesión de verificación', () => {
    expect(identityStatusFromEvent('identity.verification_session.verified')).toBe('verified');
    expect(identityStatusFromEvent('identity.verification_session.requires_input')).toBe('requires_input');
    expect(identityStatusFromEvent('identity.verification_session.processing')).toBe('processing');
    expect(identityStatusFromEvent('identity.verification_session.canceled')).toBe('canceled');
  });

  it('cualquier otro evento no cambia nada', () => {
    expect(identityStatusFromEvent('identity.verification_session.created')).toBeNull();
    expect(identityStatusFromEvent('payment_intent.succeeded')).toBeNull();
  });
});

describe('shouldReuseSession', () => {
  it('se reutiliza una sesión abierta que espera datos o que aún no se completó', () => {
    expect(shouldReuseSession('requires_input')).toBe(true);
    expect(shouldReuseSession('created')).toBe(true);
  });

  it('en proceso, verificada o cancelada no se reutiliza', () => {
    expect(shouldReuseSession('processing')).toBe(false);
    expect(shouldReuseSession('verified')).toBe(false);
    expect(shouldReuseSession('canceled')).toBe(false);
  });
});

describe('identityErrorKey: motivos de Stripe en textos propios', () => {
  it('agrupa los códigos que la persona puede corregir', () => {
    expect(identityErrorKey('document_expired')).toBe('documentExpired');
    expect(identityErrorKey('document_type_not_supported')).toBe('documentType');
    expect(identityErrorKey('country_not_supported')).toBe('documentType');
    expect(identityErrorKey('selfie_face_mismatch')).toBe('selfie');
    expect(identityErrorKey('selfie_document_missing_photo')).toBe('selfie');
    expect(identityErrorKey('selfie_unverified_other')).toBe('selfie');
    expect(identityErrorKey('device_not_supported')).toBe('device');
    expect(identityErrorKey('consent_declined')).toBe('declined');
    expect(identityErrorKey('abandoned')).toBe('abandoned');
    expect(identityErrorKey('under_supported_age')).toBe('underage');
  });

  it('lo demás, mensaje genérico', () => {
    expect(identityErrorKey('document_unverified_other')).toBe('generic');
    expect(identityErrorKey('selfie_manipulated')).toBe('generic');
    expect(identityErrorKey(null)).toBe('generic');
  });
});
