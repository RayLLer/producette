import { describe, expect, it } from 'vitest';
import {
  CONTRACT_STATUSES,
  PREVAILING_LANGUAGE,
  contractDueAt,
  contractLanguage,
  contractTransition,
  isOpenContract,
  signatureNameError,
  SIGNATURE_NAME_MAX,
} from './contracts';
import { contractDeadlines } from './deadlines';
import { CONTRACT_TEMPLATE_VERSION, CONTRACT_TEXT, fillTemplate } from './contract-template';

const HOUR = 3_600_000;
const t0 = new Date('2027-01-10T15:00:00Z');

describe('idioma del contrato (alcance 134; decisión del 28 de diciembre)', () => {
  it('el idioma de los dos si coincide; bilingüe si difiere, y prevalece el inglés', () => {
    expect(contractLanguage('es', 'es')).toBe('es');
    expect(contractLanguage('en', 'en')).toBe('en');
    expect(contractLanguage('es', 'en')).toBe('bilingual');
    expect(contractLanguage('en', 'es')).toBe('bilingual');
    expect(PREVAILING_LANGUAGE).toBe('en');
  });
});

describe('estados del contrato (decisiones del 28 de diciembre)', () => {
  it('el Host firma primero; después el Cliente firma y paga', () => {
    expect(contractTransition('awaiting_host', 'hostSign', 'host')).toBe('awaiting_client');
    expect(contractTransition('awaiting_client', 'clientSign', 'client')).toBe('awaiting_payment');
    expect(contractTransition('awaiting_payment', 'pay', 'system')).toBe('paid');
  });

  it('nadie firma fuera de su turno ni en lugar del otro', () => {
    expect(contractTransition('awaiting_host', 'clientSign', 'client')).toBeNull();
    expect(contractTransition('awaiting_client', 'hostSign', 'host')).toBeNull();
    expect(contractTransition('awaiting_host', 'hostSign', 'client')).toBeNull();
    expect(contractTransition('awaiting_client', 'pay', 'system')).toBeNull();
  });

  it('vence sin firmas o sin pago, nunca después de pagado', () => {
    for (const s of ['awaiting_host', 'awaiting_client', 'awaiting_payment'] as const) {
      expect(contractTransition(s, 'expire', 'system')).toBe('expired');
      expect(isOpenContract(s)).toBe(true);
    }
    expect(contractTransition('paid', 'expire', 'system')).toBeNull();
    expect(contractTransition('expired', 'hostSign', 'host')).toBeNull();
    expect(isOpenContract('paid')).toBe(false);
    expect(isOpenContract('expired')).toBe(false);
    expect(CONTRACT_STATUSES).toEqual(['awaiting_host', 'awaiting_client', 'awaiting_payment', 'paid', 'expired']);
  });
});

describe('plazos del contrato', () => {
  const start = new Date(t0.getTime() + 10 * 24 * HOUR);

  it('el Host tiene 12 h para firmar y el contrato vence a las 24 h', () => {
    expect(contractDeadlines(t0, start, 1)).toEqual({
      hostSignDueAt: new Date(t0.getTime() + 12 * HOUR),
      expiresAt: new Date(t0.getTime() + 24 * HOUR),
    });
  });

  it('con escala (dev y staging) se acortan los dos', () => {
    expect(contractDeadlines(t0, start, 0.01)).toEqual({
      hostSignDueAt: new Date(t0.getTime() + Math.round(0.12 * HOUR)),
      expiresAt: new Date(t0.getTime() + Math.round(0.24 * HOUR)),
    });
  });

  it('nunca pasan del inicio de la reserva', () => {
    const soon = new Date(t0.getTime() + 20 * HOUR);
    expect(contractDeadlines(t0, soon, 1)).toEqual({ hostSignDueAt: new Date(t0.getTime() + 12 * HOUR), expiresAt: soon });
    const sooner = new Date(t0.getTime() + 6 * HOUR);
    expect(contractDeadlines(t0, sooner, 1)).toEqual({ hostSignDueAt: sooner, expiresAt: sooner });
  });

  it('el vencimiento que toca: la firma del Host mientras la espera, si no las 24 h', () => {
    const d = contractDeadlines(t0, start, 1);
    expect(contractDueAt({ status: 'awaiting_host', ...d })).toEqual(d.hostSignDueAt);
    expect(contractDueAt({ status: 'awaiting_client', ...d })).toEqual(d.expiresAt);
    // A payment may be in progress at the 24 h: sweep asks Stripe and waits up to 30 min more.
    expect(contractDueAt({ status: 'awaiting_payment', ...d })).toEqual(new Date(d.expiresAt.getTime() + 30 * 60_000));
    expect(contractDueAt({ status: 'paid', ...d })).toBeNull();
    expect(contractDueAt({ status: 'expired', ...d })).toBeNull();
  });
});

describe('nombre escrito al firmar', () => {
  it('pide nombre y apellido, sin pasar del máximo', () => {
    expect(signatureNameError('Ana Pérez')).toBeNull();
    expect(signatureNameError('  María José  de la Torre ')).toBeNull();
    expect(signatureNameError('')).toBe('required');
    expect(signatureNameError('   ')).toBe('required');
    expect(signatureNameError('Ana')).toBe('fullName');
    expect(signatureNameError(`Ana ${'x'.repeat(SIGNATURE_NAME_MAX)}`)).toBe('tooLong');
  });
});

describe('plantilla del contrato', () => {
  it('las dos versiones tienen las mismas partes y el mismo número de condiciones', () => {
    expect(Object.keys(CONTRACT_TEXT.es).sort()).toEqual(Object.keys(CONTRACT_TEXT.en).sort());
    expect(CONTRACT_TEXT.es.clauses).toHaveLength(CONTRACT_TEXT.en.clauses.length);
    expect(Object.keys(CONTRACT_TEXT.es.lineKinds)).toEqual(Object.keys(CONTRACT_TEXT.en.lineKinds));
    expect(CONTRACT_TEMPLATE_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}/);
  });

  it('el encabezado de facilitador lleva a las dos partes (alcance 132)', () => {
    expect(fillTemplate(CONTRACT_TEXT.es.header, { client: 'Ana Pérez', host: 'Loft Miami LLC' })).toBe(
      'Contrato entre Ana Pérez y Loft Miami LLC, facilitado por Producette como plataforma tecnológica.',
    );
    expect(fillTemplate('{a} y {b}', { a: '1' })).toBe('1 y {b}');
  });

  it('no dice "escrow" ni "empleados" (CLAUDE.md)', () => {
    const all = JSON.stringify(CONTRACT_TEXT).toLowerCase();
    expect(all).not.toContain('escrow');
    // "empleador" sí: el alcance dice que Producette no lo es (línea 11).
    expect(all).not.toMatch(/\bemplead[oa]s?\b/);
    expect(all).not.toMatch(/\bemployees?\b/);
    expect(all).toContain('pago protegido');
    expect(all).toContain('protected payment');
  });
});
