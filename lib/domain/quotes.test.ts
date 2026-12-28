import { describe, expect, it } from 'vitest';
import {
  MAX_QUOTE_CENTS,
  MAX_QUOTE_LINES,
  MIN_QUOTE_CENTS,
  catalogLines,
  counterError,
  INSTANT_BOOK_MIN_DAYS,
  QUOTE_FILTERS,
  instantBookEligible,
  matchesQuoteFilter,
  negotiationStatus,
  REJECT_REASONS,
  rejectError,
  dayLine,
  isActive,
  lineAmount,
  linesTotal,
  overtimeLine,
  quoteError,
  quoteTimeError,
  quotesToWithdraw,
  transition,
  type QuoteLine,
} from './quotes';

const HOUR = 3_600_000;
// Martes 1 de diciembre de 2026, 10:00 am en Miami.
const now = new Date('2026-12-01T15:00:00Z');
const hours = (n: number) => new Date(now.getTime() + n * HOUR);

describe('máquina de estados (alcance: Borrador … Convertida)', () => {
  const quote = (status: Parameters<typeof transition>[0]['status']) => ({ kind: 'quote' as const, status });
  const counter = (status: Parameters<typeof transition>[0]['status']) => ({ kind: 'counter' as const, status });

  it('el Host envía un borrador y la retira mientras está activa', () => {
    expect(transition(quote('draft'), 'send', 'host')).toBe('sent');
    expect(transition(quote('sent'), 'withdraw', 'host')).toBe('withdrawn');
    expect(transition(quote('viewed'), 'withdraw', 'host')).toBe('withdrawn');
  });

  it('el Cliente la ve, la acepta, la rechaza o contraoferta', () => {
    expect(transition(quote('sent'), 'view', 'client')).toBe('viewed');
    expect(transition(quote('viewed'), 'view', 'client')).toBeNull(); // ya vista
    for (const from of ['sent', 'viewed'] as const) {
      expect(transition(quote(from), 'accept', 'client')).toBe('accepted');
      expect(transition(quote(from), 'reject', 'client')).toBe('rejected');
      expect(transition(quote(from), 'counter', 'client')).toBe('countered');
    }
  });

  it('cada parte solo hace lo suyo', () => {
    expect(transition(quote('sent'), 'accept', 'host')).toBeNull();
    expect(transition(quote('sent'), 'withdraw', 'client')).toBeNull();
    expect(transition(quote('draft'), 'send', 'client')).toBeNull();
    expect(transition(quote('sent'), 'expire', 'client')).toBeNull();
    expect(transition(quote('accepted'), 'convert', 'host')).toBeNull();
  });

  it('vence o se convierte solo por el sistema', () => {
    expect(transition(quote('sent'), 'expire', 'system')).toBe('expired');
    expect(transition(quote('viewed'), 'expire', 'system')).toBe('expired');
    expect(transition(quote('accepted'), 'convert', 'system')).toBe('converted');
    expect(transition(quote('draft'), 'expire', 'system')).toBeNull();
  });

  it('aceptada: el contrato que vence sin firmas o sin pago la deja Vencida (N8, decisión del 28 de diciembre)', () => {
    expect(transition(quote('accepted'), 'lapse', 'system')).toBe('expired');
    expect(transition(counter('accepted'), 'lapse', 'system')).toBe('expired');
    expect(transition(quote('accepted'), 'lapse', 'host')).toBeNull();
    expect(transition(quote('sent'), 'lapse', 'system')).toBeNull();
    expect(transition(quote('accepted'), 'expire', 'system')).toBeNull();
  });

  it('los estados finales no cambian', () => {
    for (const status of ['rejected', 'withdrawn', 'expired', 'converted', 'countered'] as const) {
      for (const event of ['send', 'view', 'counter', 'accept', 'reject', 'withdraw', 'expire', 'convert', 'lapse'] as const) {
        for (const actor of ['client', 'host', 'system'] as const) expect(transition(quote(status), event, actor)).toBeNull();
      }
    }
  });

  it('una contraoferta la responde el Host; si él envía otra cotización encima, se retira', () => {
    expect(transition(counter('sent'), 'view', 'host')).toBe('viewed');
    expect(transition(counter('sent'), 'accept', 'host')).toBe('accepted');
    expect(transition(counter('viewed'), 'reject', 'host')).toBe('rejected');
    expect(transition(counter('sent'), 'withdraw', 'host')).toBe('withdrawn');
    expect(transition(counter('sent'), 'expire', 'system')).toBe('expired');
    expect(transition(counter('accepted'), 'convert', 'system')).toBe('converted');
    // Una sola contraoferta por cotización: no se contraoferta una contraoferta.
    expect(transition(counter('sent'), 'counter', 'host')).toBeNull();
    expect(transition(counter('sent'), 'counter', 'client')).toBeNull();
    expect(transition(counter('sent'), 'accept', 'client')).toBeNull();
  });

  it('activas: enviada o vista', () => {
    expect(['draft', 'sent', 'viewed', 'countered', 'accepted'].filter((s) => isActive(s as never))).toEqual(['sent', 'viewed']);
  });
});

describe('líneas y montos', () => {
  const line = (l: Partial<QuoteLine>): QuoteLine => ({ kind: 'extra', description: 'Extra', quantity: 1, unitCents: 1000, ...l });

  it('cantidad × precio; el descuento resta', () => {
    expect(lineAmount(line({ kind: 'hours', quantity: 4, unitCents: 15000 }))).toBe(60000);
    expect(lineAmount(line({ kind: 'discount', quantity: 1, unitCents: 5000 }))).toBe(-5000);
    expect(linesTotal([line({ kind: 'hours', quantity: 4, unitCents: 15000 }), line({ kind: 'cleaning', unitCents: 7500 }), line({ kind: 'discount', unitCents: 2500 })])).toBe(65000);
  });

  it('desde el catálogo: horas × tarifa por hora y limpieza; día y hora extra a mano', () => {
    const listing = { hourlyPriceCents: 15000, dailyPriceCents: 100000, overtimeHourlyCents: 20000, cleaningFeeCents: 7500 };
    expect(catalogLines(listing, 6)).toEqual([
      { kind: 'hours', description: '', quantity: 6, unitCents: 15000 },
      { kind: 'cleaning', description: '', quantity: 1, unitCents: 7500 },
    ]);
    expect(catalogLines({ ...listing, cleaningFeeCents: null }, 3)).toEqual([{ kind: 'hours', description: '', quantity: 3, unitCents: 15000 }]);
    expect(dayLine(listing)).toEqual({ kind: 'day', description: '', quantity: 1, unitCents: 100000 });
    expect(dayLine({ ...listing, dailyPriceCents: null })).toBeNull();
    expect(overtimeLine(listing)).toEqual({ kind: 'overtime', description: '', quantity: 1, unitCents: 20000 });
    expect(overtimeLine({ ...listing, overtimeHourlyCents: null })).toBeNull();
  });

  const valid = { title: 'Sesión de fotos', lines: [line({ kind: 'hours', quantity: 4, unitCents: 15000 })], clause: '' };

  it('una cotización válida', () => {
    expect(quoteError(valid)).toBeNull();
  });

  it('total de al menos $1 (decisión del 21 de diciembre) y nunca más de lo que Stripe cobra', () => {
    expect(MIN_QUOTE_CENTS).toBe(100);
    expect(quoteError({ ...valid, lines: [line({ unitCents: 100 })] })).toBeNull();
    expect(quoteError({ ...valid, lines: [line({ unitCents: 99 })] })).toBe('belowMinimum');
    expect(quoteError({ ...valid, lines: [line({ unitCents: 5000 }), line({ kind: 'discount', unitCents: 5000 })] })).toBe('belowMinimum');
    expect(quoteError({ ...valid, lines: [line({ unitCents: MAX_QUOTE_CENTS }), line({ unitCents: 1 })] })).toBe('aboveMaximum');
  });

  it('líneas: al menos una, como mucho 20, enteras y con descripción si son extra o descuento', () => {
    expect(quoteError({ ...valid, lines: [] })).toBe('noLines');
    expect(quoteError({ ...valid, lines: Array.from({ length: MAX_QUOTE_LINES + 1 }, () => line({})) })).toBe('tooManyLines');
    expect(quoteError({ ...valid, lines: [line({ quantity: 0 })] })).toBe('line');
    expect(quoteError({ ...valid, lines: [line({ quantity: 1.5 })] })).toBe('line');
    expect(quoteError({ ...valid, lines: [line({ unitCents: 10.5 })] })).toBe('line');
    expect(quoteError({ ...valid, lines: [line({ unitCents: 0 })] })).toBe('line');
    expect(quoteError({ ...valid, lines: [line({ description: '  ' })] })).toBe('line');
    expect(quoteError({ ...valid, lines: [line({ kind: 'hours', description: '', quantity: 2, unitCents: 5000 })] })).toBeNull();
    expect(quoteError({ ...valid, lines: [line({ description: 'x'.repeat(121) })] })).toBe('line');
  });

  it('título obligatorio y cláusula opcional con largo máximo', () => {
    expect(quoteError({ ...valid, title: '   ' })).toBe('title');
    expect(quoteError({ ...valid, title: 'x'.repeat(121) })).toBe('title');
    expect(quoteError({ ...valid, clause: 'x'.repeat(2001) })).toBe('clause');
  });
});

describe('fecha y horario de una cotización', () => {
  const at = (h: number) => hours(h); // en punto y media hora: válidos

  it('desde el chat: las reglas de una solicitud (48 h a 3 meses, media hora, 1–24 h)', () => {
    expect(quoteTimeError({ start: at(48), hours: 3, now, fromRequest: false })).toBeNull();
    expect(quoteTimeError({ start: at(47), hours: 3, now, fromRequest: false })).toBe('tooSoon');
    expect(quoteTimeError({ start: new Date('2027-03-02T15:00:00Z'), hours: 3, now, fromRequest: false })).toBe('tooFar');
    expect(quoteTimeError({ start: new Date(at(48).getTime() + 10 * 60_000), hours: 3, now, fromRequest: false })).toBe('step');
    expect(quoteTimeError({ start: at(48), hours: 25, now, fromRequest: false })).toBe('duration');
    expect(quoteTimeError({ start: at(48), hours: 0, now, fromRequest: false })).toBe('duration');
  });

  it('desde una solicitud: basta con que falte más de 24 h para el inicio', () => {
    // La solicitud se pidió con 48 h y el Host tuvo 24 h para responder (decisión del 15 de diciembre).
    expect(quoteTimeError({ start: at(30), hours: 3, now, fromRequest: true })).toBeNull();
    expect(quoteTimeError({ start: at(24), hours: 3, now, fromRequest: true })).toBe('tooSoon');
  });
});

describe('varias cotizaciones a la vez (decisión del 21 de diciembre)', () => {
  const active = [
    { id: 'a', listingId: 'L1', start: hours(50), end: hours(54) },
    { id: 'b', listingId: 'L1', start: hours(54), end: hours(58) }, // empieza cuando termina a
    { id: 'c', listingId: 'L2', start: hours(50), end: hours(54) }, // otra publicación
  ];

  it('una nueva para la misma publicación con horario superpuesto retira la anterior', () => {
    expect(quotesToWithdraw({ listingId: 'L1', start: hours(52), end: hours(53) }, active)).toEqual(['a']);
    expect(quotesToWithdraw({ listingId: 'L1', start: hours(53), end: hours(55) }, active)).toEqual(['a', 'b']);
  });

  it('las que solo se tocan en un extremo, o son de otra publicación, siguen activas', () => {
    expect(quotesToWithdraw({ listingId: 'L1', start: hours(58), end: hours(60) }, active)).toEqual([]);
    expect(quotesToWithdraw({ listingId: 'L3', start: hours(50), end: hours(54) }, active)).toEqual([]);
  });
});

describe('contraoferta (decisión del 21 de diciembre)', () => {
  it('solo otro total, de al menos $1, con nota y cláusula opcionales', () => {
    expect(counterError({ priceCents: 50000, originalPriceCents: 60000, note: 'Nuestro presupuesto es menor', clause: '' })).toBeNull();
    expect(counterError({ priceCents: 60000, originalPriceCents: 60000, note: '', clause: '' })).toBe('samePrice');
    expect(counterError({ priceCents: 99, originalPriceCents: 60000, note: '', clause: '' })).toBe('belowMinimum');
    expect(counterError({ priceCents: 500.5, originalPriceCents: 60000, note: '', clause: '' })).toBe('belowMinimum');
    expect(counterError({ priceCents: MAX_QUOTE_CENTS + 1, originalPriceCents: 60000, note: '', clause: '' })).toBe('aboveMaximum');
    expect(counterError({ priceCents: 50000, originalPriceCents: 60000, note: 'x'.repeat(501), clause: '' })).toBe('note');
    expect(counterError({ priceCents: 50000, originalPriceCents: 60000, note: '', clause: 'x'.repeat(2001) })).toBe('clause');
  });

  it('el precio puede subir o bajar: solo tiene que cambiar (decisión de la 7b)', () => {
    expect(counterError({ priceCents: 65000, originalPriceCents: 60000, note: 'Sumamos una hora de montaje', clause: '' })).toBeNull();
    expect(counterError({ priceCents: 59999, originalPriceCents: 60000, note: '', clause: '' })).toBeNull();
  });
});

describe('rechazo (decisión de la 7b)', () => {
  it('motivo opcional de una lista corta y nota opcional', () => {
    expect(REJECT_REASONS).toEqual(['price', 'dates', 'foundOther', 'other']);
    expect(rejectError({ reason: null, note: '' })).toBeNull();
    for (const reason of REJECT_REASONS) expect(rejectError({ reason, note: 'Gracias igual' })).toBeNull();
    expect(rejectError({ reason: 'budget' as never, note: '' })).toBe('reason');
    expect(rejectError({ reason: 'price', note: 'x'.repeat(501) })).toBe('note');
    expect(rejectError({ reason: null, note: ` ${'x'.repeat(500)} ` })).toBeNull();
  });
});

describe('Reserva Inmediata (alcance línea 32; decisiones de la 7c)', () => {
  it('desde 10 días antes del inicio; antes de eso es una solicitud normal', () => {
    expect(INSTANT_BOOK_MIN_DAYS).toBe(10);
    expect(instantBookEligible({ start: hours(10 * 24), now })).toBe(true);
    expect(instantBookEligible({ start: hours(10 * 24 - 0.5), now })).toBe(false);
    expect(instantBookEligible({ start: hours(48), now })).toBe(false);
    expect(instantBookEligible({ start: hours(60 * 24), now })).toBe(true);
  });
});

describe('"Mis cotizaciones": una fila por negociación (decisión de la 7c)', () => {
  const future = hours(24);
  const past = hours(-1);
  it('sin contraoferta, el estado de la cotización (vencida si pasó su fecha aunque sweep no la marcó)', () => {
    expect(negotiationStatus({ status: 'sent', validUntil: future }, null, now)).toBe('sent');
    expect(negotiationStatus({ status: 'viewed', validUntil: past }, null, now)).toBe('expired');
    expect(negotiationStatus({ status: 'accepted', validUntil: past }, null, now)).toBe('accepted');
    expect(negotiationStatus({ status: 'withdrawn', validUntil: future }, null, now)).toBe('withdrawn');
  });

  it('con contraoferta manda la última versión: abierta se ve como Contraoferta', () => {
    const quote = { status: 'countered' as const, validUntil: future };
    expect(negotiationStatus(quote, { status: 'sent', validUntil: future }, now)).toBe('countered');
    expect(negotiationStatus(quote, { status: 'viewed', validUntil: future }, now)).toBe('countered');
    expect(negotiationStatus(quote, { status: 'viewed', validUntil: past }, now)).toBe('expired');
    expect(negotiationStatus(quote, { status: 'accepted', validUntil: future }, now)).toBe('accepted');
    expect(negotiationStatus(quote, { status: 'rejected', validUntil: future }, now)).toBe('rejected');
  });

  it('filtros: todas, activas, aceptadas, cerradas y favoritas', () => {
    expect(QUOTE_FILTERS).toEqual(['all', 'active', 'accepted', 'closed', 'favorites']);
    expect(matchesQuoteFilter('sent', false, 'active')).toBe(true);
    expect(matchesQuoteFilter('viewed', false, 'active')).toBe(true);
    expect(matchesQuoteFilter('countered', false, 'active')).toBe(true);
    expect(matchesQuoteFilter('accepted', false, 'accepted')).toBe(true);
    expect(matchesQuoteFilter('converted', false, 'accepted')).toBe(true);
    for (const s of ['rejected', 'withdrawn', 'expired'] as const) {
      expect(matchesQuoteFilter(s, false, 'closed')).toBe(true);
      expect(matchesQuoteFilter(s, false, 'active')).toBe(false);
    }
    expect(matchesQuoteFilter('expired', true, 'favorites')).toBe(true);
    expect(matchesQuoteFilter('sent', false, 'favorites')).toBe(false);
    expect(matchesQuoteFilter('rejected', false, 'all')).toBe(true);
  });
});
