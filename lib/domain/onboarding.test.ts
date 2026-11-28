import { describe, expect, it } from 'vitest';
import {
  LEGAL_VERSIONS,
  missingAcceptances,
  normalizeDisplayName,
  onboardingComplete,
} from './onboarding';

const current = { terms: 't2', privacy: 'p2', adult: '1' } as const;

describe('missingAcceptances', () => {
  it('sin aceptaciones, faltan los tres documentos', () => {
    expect(missingAcceptances([], current)).toEqual(['terms', 'privacy', 'adult']);
  });

  it('con la versión vigente de todo, no falta nada', () => {
    const accepted = [
      { document: 'terms', version: 't2' },
      { document: 'privacy', version: 'p2' },
      { document: 'adult', version: '1' },
    ];
    expect(missingAcceptances(accepted, current)).toEqual([]);
  });

  it('una versión nueva de Términos obliga a aceptarla otra vez', () => {
    const accepted = [
      { document: 'terms', version: 't1' },
      { document: 'privacy', version: 'p2' },
      { document: 'adult', version: '1' },
    ];
    expect(missingAcceptances(accepted, current)).toEqual(['terms']);
  });

  it('las versiones viejas guardadas no estorban si también está la vigente', () => {
    const accepted = [
      { document: 'terms', version: 't1' },
      { document: 'terms', version: 't2' },
      { document: 'privacy', version: 'p2' },
      { document: 'adult', version: '1' },
    ];
    expect(missingAcceptances(accepted, current)).toEqual([]);
  });

  it('las versiones vigentes por defecto existen para los tres documentos', () => {
    expect(Object.keys(LEGAL_VERSIONS).sort()).toEqual(['adult', 'privacy', 'terms']);
  });
});

describe('onboardingComplete', () => {
  const all = [
    { document: 'terms', version: 't2' },
    { document: 'privacy', version: 'p2' },
    { document: 'adult', version: '1' },
  ];

  it('completo con todo aceptado y nombre', () => {
    expect(onboardingComplete({ accepted: all, displayName: 'Ana' }, current)).toBe(true);
  });

  it('incompleto sin nombre', () => {
    expect(onboardingComplete({ accepted: all, displayName: null }, current)).toBe(false);
    expect(onboardingComplete({ accepted: all, displayName: '   ' }, current)).toBe(false);
  });

  it('incompleto si falta una aceptación', () => {
    expect(onboardingComplete({ accepted: all.slice(1), displayName: 'Ana' }, current)).toBe(false);
  });
});

describe('normalizeDisplayName', () => {
  it('recorta y une espacios repetidos', () => {
    expect(normalizeDisplayName('  Ana   María  ')).toBe('Ana María');
  });

  it('rechaza vacío, demasiado largo o con caracteres de control', () => {
    expect(normalizeDisplayName('   ')).toBeNull();
    expect(normalizeDisplayName('a'.repeat(61))).toBeNull();
    expect(normalizeDisplayName('Ana\u0000')).toBeNull();
  });

  it('acepta acentos, ñ y 60 caracteres', () => {
    expect(normalizeDisplayName('José Muñoz')).toBe('José Muñoz');
    expect(normalizeDisplayName('a'.repeat(60))).toBe('a'.repeat(60));
  });
});
