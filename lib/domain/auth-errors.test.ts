import { describe, expect, it } from 'vitest';
import {
  authErrorReason,
  authFormErrorKey,
  legacyAuthPath,
  localeFrom,
  parseAuthErrorReason,
} from './auth-errors';

describe('authErrorReason', () => {
  it('enlace vencido o ya usado', () => {
    expect(authErrorReason('otp_expired')).toBe('link_expired');
    expect(authErrorReason('flow_state_expired')).toBe('link_expired');
    expect(authErrorReason('flow_state_not_found')).toBe('link_expired');
  });

  it('límite de envíos', () => {
    expect(authErrorReason('over_email_send_rate_limit')).toBe('rate_limited');
  });

  it('cualquier otro código es desconocido', () => {
    expect(authErrorReason('algo_nuevo')).toBe('unknown');
    expect(authErrorReason(null)).toBe('unknown');
    expect(authErrorReason(undefined)).toBe('unknown');
  });
});

describe('parseAuthErrorReason', () => {
  it('solo acepta motivos conocidos de la URL', () => {
    expect(parseAuthErrorReason('link_expired')).toBe('link_expired');
    expect(parseAuthErrorReason('missing_token')).toBe('missing_token');
    expect(parseAuthErrorReason('oauth_failed')).toBe('oauth_failed');
    expect(parseAuthErrorReason('<script>')).toBe('unknown');
    expect(parseAuthErrorReason(undefined)).toBe('unknown');
  });
});

describe('authFormErrorKey: errores de Supabase en los formularios, traducibles', () => {
  it('credenciales, email sin confirmar, contraseña débil y límites', () => {
    expect(authFormErrorKey('invalid_credentials')).toBe('invalidCredentials');
    expect(authFormErrorKey('email_not_confirmed')).toBe('emailNotConfirmed');
    expect(authFormErrorKey('weak_password')).toBe('weakPassword');
    expect(authFormErrorKey('same_password')).toBe('samePassword');
    expect(authFormErrorKey('over_email_send_rate_limit')).toBe('rateLimited');
    expect(authFormErrorKey('over_request_rate_limit')).toBe('rateLimited');
  });

  it('cualquier otro código da un mensaje genérico (nunca el texto en inglés de Supabase)', () => {
    expect(authFormErrorKey('unexpected_failure')).toBe('generic');
    expect(authFormErrorKey(undefined)).toBe('generic');
  });
});

describe('legacyAuthPath: direcciones viejas /auth/* a las páginas con idioma', () => {
  it('páginas de la plantilla', () => {
    expect(legacyAuthPath('/auth/login')).toBe('/login');
    expect(legacyAuthPath('/auth/sign-up')).toBe('/sign-up');
    expect(legacyAuthPath('/auth/sign-up-success')).toBe('/sign-up/success');
    expect(legacyAuthPath('/auth/forgot-password')).toBe('/forgot-password');
    expect(legacyAuthPath('/auth/update-password')).toBe('/update-password');
    expect(legacyAuthPath('/auth/error')).toBe('/auth-error');
  });

  it('las rutas del servidor no se tocan', () => {
    expect(legacyAuthPath('/auth/confirm')).toBeNull();
    expect(legacyAuthPath('/auth/callback')).toBeNull();
    expect(legacyAuthPath('/auth/continue')).toBeNull();
    expect(legacyAuthPath('/auth/otra')).toBeNull();
  });
});

describe('localeFrom: idioma de una petición', () => {
  it('cookie del sitio, luego Accept-Language, luego español', () => {
    expect(localeFrom('en', 'es-ES,es;q=0.9')).toBe('en');
    expect(localeFrom(undefined, 'fr-FR,en-US;q=0.8,es;q=0.5')).toBe('en');
    expect(localeFrom(undefined, 'es-419,es;q=0.9')).toBe('es');
    expect(localeFrom(undefined, null)).toBe('es');
  });
});
