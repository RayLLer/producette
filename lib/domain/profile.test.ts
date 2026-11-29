import { describe, expect, it } from 'vitest';
import { BIO_MAX, normalizeBio } from './profile';

describe('normalizeBio (presentación del perfil)', () => {
  it('vacía es válida y se guarda como null', () => {
    expect(normalizeBio('')).toEqual({ ok: true, value: null });
    expect(normalizeBio('   \n  ')).toEqual({ ok: true, value: null });
  });

  it('recorta espacios, conserva los saltos de línea y junta más de dos seguidos', () => {
    expect(normalizeBio('  Hola.\n\n\n\nSoy productora.  ')).toEqual({ ok: true, value: 'Hola.\n\nSoy productora.' });
  });

  it('acepta hasta 500 caracteres', () => {
    expect(BIO_MAX).toBe(500);
    expect(normalizeBio('a'.repeat(500)).ok).toBe(true);
    expect(normalizeBio('a'.repeat(501))).toEqual({ ok: false, error: 'bioTooLong' });
  });

  it('rechaza caracteres de control', () => {
    expect(normalizeBio('hola\u0000')).toEqual({ ok: false, error: 'bioInvalid' });
  });
});
