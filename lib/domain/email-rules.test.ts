import { describe, expect, it } from 'vitest';
import {
  EMAIL_MAX_ATTEMPTS,
  emailRetryDelayMs,
  isAllowedRecipient,
  isRetryableEmailError,
  pickSignupLocale,
} from './email-rules';

describe('isAllowedRecipient (fuera de producción)', () => {
  const list = 'yo@example.com, @producette.com';

  it('acepta direcciones exactas, sin distinguir mayúsculas', () => {
    expect(isAllowedRecipient('Yo@Example.com', list)).toBe(true);
  });

  it('acepta los alias con + de una dirección permitida (usuarios de prueba)', () => {
    expect(isAllowedRecipient('yo+cliente1@example.com', list)).toBe(true);
  });

  it('acepta un dominio completo escrito como @dominio', () => {
    expect(isAllowedRecipient('patricia@producette.com', list)).toBe(true);
  });

  it('rechaza todo lo demás', () => {
    expect(isAllowedRecipient('otra@example.com', list)).toBe(false);
    expect(isAllowedRecipient('yo@example.com.evil.com', list)).toBe(false);
    expect(isAllowedRecipient('x@notproducette.com', list)).toBe(false);
  });

  it('una lista vacía no permite a nadie', () => {
    expect(isAllowedRecipient('yo@example.com', '')).toBe(false);
    expect(isAllowedRecipient('yo@example.com', undefined)).toBe(false);
  });

  it('separa por comas, punto y coma o espacios', () => {
    expect(isAllowedRecipient('b@x.com', 'a@x.com;b@x.com')).toBe(true);
    expect(isAllowedRecipient('c@x.com', 'a@x.com c@x.com')).toBe(true);
  });
});

describe('isRetryableEmailError', () => {
  it('reintenta límites, errores del servidor y fallos de red', () => {
    expect(isRetryableEmailError(429, 'rate_limit_exceeded')).toBe(true);
    expect(isRetryableEmailError(500, 'internal_server_error')).toBe(true);
    expect(isRetryableEmailError(null, 'application_error')).toBe(true);
    expect(isRetryableEmailError(409, 'concurrent_idempotent_requests')).toBe(true);
  });

  it('no reintenta errores de validación ni de configuración', () => {
    expect(isRetryableEmailError(422, 'validation_error')).toBe(false);
    expect(isRetryableEmailError(403, 'invalid_from_address')).toBe(false);
    expect(isRetryableEmailError(409, 'invalid_idempotent_request')).toBe(false);
  });

  it('la cuota diaria agotada se reintenta más tarde (no se pierde el email)', () => {
    expect(isRetryableEmailError(429, 'daily_quota_exceeded')).toBe(true);
  });
});

describe('emailRetryDelayMs', () => {
  it('duplica la espera desde 1 minuto hasta un máximo de 1 hora', () => {
    const min = 60_000;
    expect([1, 2, 3, 4, 5, 6, 7].map(emailRetryDelayMs)).toEqual([
      1 * min, 2 * min, 4 * min, 8 * min, 16 * min, 32 * min, 60 * min,
    ]);
    expect(EMAIL_MAX_ATTEMPTS).toBe(8);
  });
});

describe('pickSignupLocale', () => {
  it('la cookie de idioma del sitio manda', () => {
    expect(pickSignupLocale('en', ['es-ES'])).toBe('en');
    expect(pickSignupLocale('es', ['en-US'])).toBe('es');
  });

  it('sin cookie, el primer idioma soportado del navegador', () => {
    expect(pickSignupLocale(undefined, ['fr-FR', 'en-US', 'es'])).toBe('en');
    expect(pickSignupLocale(null, ['es-419'])).toBe('es');
  });

  it('por defecto, español', () => {
    expect(pickSignupLocale('de', ['fr-FR'])).toBe('es');
    expect(pickSignupLocale(undefined, [])).toBe('es');
  });
});
