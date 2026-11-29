import { describe, expect, it } from 'vitest';
import { render } from '@react-email/components';
import { EMAIL_TEMPLATES } from './index';

describe('plantillas de email', () => {
  it('la prueba se renderiza en español e inglés, con su idioma en <html lang>', async () => {
    const es = EMAIL_TEMPLATES.test!({ locale: 'es', nonProduction: true, siteUrl: 'https://x.test' }, {});
    const en = EMAIL_TEMPLATES.test!({ locale: 'en', nonProduction: false, siteUrl: 'https://x.test' }, {});

    expect(es.subject).toBe('Prueba de envío de Producette');
    expect(en.subject).toBe('Producette email test');

    const esHtml = await render(es.react);
    const enHtml = await render(en.react);
    expect(esHtml).toContain('lang="es"');
    expect(esHtml).toContain('El envío de emails funciona');
    expect(esHtml).toContain('entorno que no es producción');
    expect(enHtml).toContain('lang="en"');
    expect(enHtml).toContain('Email sending works');
    expect(enHtml).not.toContain('non-production');
  });
});

describe('email de una notificación', () => {
  it('usa el texto del aviso en el idioma del destinatario y enlaza con idioma', async () => {
    const ctx = { nonProduction: false, siteUrl: 'https://producette.com/' };
    const es = EMAIL_TEMPLATES.notification!({ ...ctx, locale: 'es' }, { kind: 'test', link: '/account' });
    const en = EMAIL_TEMPLATES.notification!({ ...ctx, locale: 'en' }, { kind: 'test', link: '/es/account' });
    expect(es.subject).toBe('Notificación de prueba');
    expect(en.subject).toBe('Test notification');
    expect(await render(es.react)).toContain('href="https://producette.com/es/account"');
    expect(await render(en.react)).toContain('href="https://producette.com/en/account"');
  });

  it('un enlace externo nunca sale en el email; va a las notificaciones', async () => {
    const out = EMAIL_TEMPLATES.notification!(
      { locale: 'es', nonProduction: false, siteUrl: 'https://producette.com' },
      { kind: 'test', link: 'https://evil.com' },
    );
    const html = await render(out.react);
    expect(html).not.toContain('evil.com');
    expect(html).toContain('href="https://producette.com/es/notifications"');
  });

  it('un tipo desconocido no se envía', () => {
    expect(() =>
      EMAIL_TEMPLATES.notification!({ locale: 'es', nonProduction: false, siteUrl: 'https://x' }, { kind: 'otro' }),
    ).toThrow();
  });
});
