import { describe, expect, it } from 'vitest';
import { FOUNDER_LIMIT, feePercents, foundersLeft, initialsFor, publicHostName } from './account-display';

describe('initialsFor', () => {
  it('primera letra del primer y del último nombre, en mayúsculas', () => {
    expect(initialsFor('daniela ramírez')).toBe('DR');
    expect(initialsFor('Ana María López Pérez')).toBe('AP');
  });

  it('un solo nombre da una letra; acentos y ñ se conservan', () => {
    expect(initialsFor('Ñandú')).toBe('Ñ');
    expect(initialsFor('  Óscar  ')).toBe('Ó');
  });

  it('sin nombre usa el email; sin nada, un signo genérico', () => {
    expect(initialsFor(null, 'ray@example.com')).toBe('R');
    expect(initialsFor('', undefined)).toBe('?');
  });
});

describe('foundersLeft', () => {
  it('100 lugares de fundador (alcance 257)', () => {
    expect(FOUNDER_LIMIT).toBe(100);
    expect(foundersLeft(0)).toBe(100);
    expect(foundersLeft(63)).toBe(37);
  });

  it('nunca negativo', () => {
    expect(foundersLeft(100)).toBe(0);
    expect(foundersLeft(140)).toBe(0);
  });
});

describe('feePercents', () => {
  it('pasa las tasas de fee_settings a porcentajes para los textos', () => {
    expect(feePercents({ providerBps: 1000, clientBps: 500, founderBps: 800, referralBps: 300 })).toEqual({
      clientFee: '5',
      hostFee: '10',
      founderFee: '8',
      referralFee: '3',
      hostShare: '90',
      founderShare: '92',
    });
  });

  it('conserva decimales cuando los hay', () => {
    expect(feePercents({ providerBps: 1050, clientBps: 525, founderBps: 800, referralBps: 300 })).toMatchObject({
      clientFee: '5.25',
      hostFee: '10.5',
      hostShare: '89.5',
    });
  });
});

describe('publicHostName: nombre e inicial del apellido (decisión del 14 de diciembre)', () => {
  it('nombre y la inicial de la segunda palabra, como en el prototipo', () => {
    expect(publicHostName('Marcos López')).toBe('Marcos L.');
    expect(publicHostName('  marcos   lópez pérez ')).toBe('marcos L.');
    expect(publicHostName('Ángel Ñúñez')).toBe('Ángel Ñ.');
  });

  it('una sola palabra queda igual; sin nombre, null', () => {
    expect(publicHostName('Lucía')).toBe('Lucía');
    expect(publicHostName('   ')).toBeNull();
    expect(publicHostName(null)).toBeNull();
  });

  it('las iniciales del avatar salen del nombre público, nunca del apellido completo', () => {
    expect(initialsFor(publicHostName('Marcos López Pérez'))).toBe('ML');
  });
});
