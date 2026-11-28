import { describe, expect, it } from 'vitest';
import { SENTRY_DATA_COLLECTION, scrubEvent, sentryEnabled } from './sentry-scrub';

describe('scrubEvent: nada de datos personales hacia Sentry', () => {
  it('borra cookies, cuerpo de la petición y cabeceras sensibles', () => {
    const out = scrubEvent({
      request: {
        url: 'https://producette.com/es/onboarding',
        cookies: { sb: 'x' },
        data: { displayName: 'Ana' },
        query_string: 'email=ana@example.com',
        headers: { cookie: 'a=b', authorization: 'Bearer x', 'x-forwarded-for': '1.2.3.4', 'user-agent': 'UA' },
      },
    });
    expect(out?.request).toEqual({
      url: 'https://producette.com/es/onboarding',
      headers: { 'user-agent': 'UA' },
    });
  });

  it('del usuario solo deja el id', () => {
    const out = scrubEvent({ user: { id: 'u1', email: 'ana@example.com', username: 'Ana', ip_address: '1.2.3.4' } });
    expect(out?.user).toEqual({ id: 'u1' });
  });

  it('reemplaza emails en el mensaje, las excepciones y las migas de pan', () => {
    const out = scrubEvent({
      message: 'falló ana@example.com',
      exception: { values: [{ type: 'Error', value: 'no existe juan.perez+1@gmail.com' }] },
      breadcrumbs: [{ message: 'login de ana@example.com', data: { url: '/x?email=ana@example.com' } }],
    });
    expect(out?.message).toBe('falló [email]');
    expect(out?.exception?.values?.[0]?.value).toBe('no existe [email]');
    expect(out?.breadcrumbs?.[0]).toEqual({ message: 'login de [email]' });
  });

  it('quita emails de la URL', () => {
    const out = scrubEvent({ request: { url: 'https://producette.com/x?to=ana@example.com' } });
    expect(out?.request?.url).toBe('https://producette.com/x?to=[email]');
  });
});

describe('sentryEnabled', () => {
  it('activo en staging y producción', () => {
    expect(sentryEnabled('staging', undefined)).toBe(true);
    expect(sentryEnabled('production', undefined)).toBe(true);
  });

  it('en local solo con SENTRY_LOCAL=1', () => {
    expect(sentryEnabled('local', undefined)).toBe(false);
    expect(sentryEnabled('local', '0')).toBe(false);
    expect(sentryEnabled('local', '1')).toBe(true);
  });
});

describe('SENTRY_DATA_COLLECTION', () => {
  it('no recoge usuario, cookies, cuerpos, parámetros ni variables', () => {
    expect(SENTRY_DATA_COLLECTION).toMatchObject({
      userInfo: false,
      cookies: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
      httpHeaders: { response: false },
    });
    const allowed = SENTRY_DATA_COLLECTION.httpHeaders.request.allow;
    expect(allowed).not.toContain('cookie');
    expect(allowed).not.toContain('authorization');
    expect(allowed).not.toContain('x-forwarded-for');
  });
});
