import { describe, expect, it } from 'vitest';
import { render } from '@react-email/components';
import { EMAIL_TEMPLATES } from './index';

describe('plantillas de email', () => {
  it('la prueba se renderiza en español e inglés, con su idioma en <html lang>', async () => {
    const es = EMAIL_TEMPLATES.test!({ locale: 'es', nonProduction: true }, {});
    const en = EMAIL_TEMPLATES.test!({ locale: 'en', nonProduction: false }, {});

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
