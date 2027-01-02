import { describe, expect, it } from 'vitest';
import {
  PAYMENT_GRACE_MINUTES,
  paymentIdempotencyKey,
  paymentStatusFromIntent,
  settleAtExpiry,
  transferGroupOf,
} from './payments';

const MIN = 60_000;
const expiresAt = new Date('2027-01-10T15:00:00Z');
const at = (minutesAfter: number) => new Date(expiresAt.getTime() + minutesAfter * MIN);

describe('estado del pago desde el PaymentIntent', () => {
  it('traduce cada estado de Stripe a uno de los nuestros', () => {
    expect(paymentStatusFromIntent('requires_payment_method')).toBe('pending');
    expect(paymentStatusFromIntent('requires_confirmation')).toBe('pending');
    expect(paymentStatusFromIntent('requires_action')).toBe('requires_action');
    expect(paymentStatusFromIntent('processing')).toBe('processing');
    expect(paymentStatusFromIntent('succeeded')).toBe('succeeded');
    expect(paymentStatusFromIntent('canceled')).toBe('canceled');
    // Never used (no manual capture: CLAUDE.md), but never lost either.
    expect(paymentStatusFromIntent('requires_capture')).toBe('processing');
  });
});

describe('al vencer las 24 h (decisión del 2 de enero de 2027)', () => {
  it('sin intento de pago vence', () => {
    expect(settleAtExpiry({ intentStatus: null, expiresAt, now: at(1) })).toBe('expire');
  });

  it('cobrado: queda pagado, aunque el webhook no haya llegado', () => {
    expect(settleAtExpiry({ intentStatus: 'succeeded', expiresAt, now: at(1) })).toBe('paid');
    expect(settleAtExpiry({ intentStatus: 'succeeded', expiresAt, now: at(500) })).toBe('paid');
  });

  it('en proceso o con 3-D Secure abierto: espera hasta 30 minutos más, después cancela', () => {
    for (const intentStatus of ['processing', 'requires_action'] as const) {
      expect(settleAtExpiry({ intentStatus, expiresAt, now: at(1) })).toBe('wait');
      expect(settleAtExpiry({ intentStatus, expiresAt, now: at(PAYMENT_GRACE_MINUTES - 1) })).toBe('wait');
      expect(settleAtExpiry({ intentStatus, expiresAt, now: at(PAYMENT_GRACE_MINUTES) })).toBe('cancel');
    }
  });

  it('sin pagar (sin tarjeta o rechazada): cancela el intento y vence', () => {
    expect(settleAtExpiry({ intentStatus: 'requires_payment_method', expiresAt, now: at(1) })).toBe('cancel');
    expect(settleAtExpiry({ intentStatus: 'requires_confirmation', expiresAt, now: at(1) })).toBe('cancel');
  });

  it('ya cancelado: vence', () => {
    expect(settleAtExpiry({ intentStatus: 'canceled', expiresAt, now: at(1) })).toBe('expire');
  });

  it('antes de las 24 h no decide nada', () => {
    expect(settleAtExpiry({ intentStatus: 'requires_payment_method', expiresAt, now: at(-1) })).toBe('wait');
    expect(settleAtExpiry({ intentStatus: null, expiresAt, now: at(-1) })).toBe('wait');
    expect(settleAtExpiry({ intentStatus: 'succeeded', expiresAt, now: at(-1) })).toBe('paid');
  });
});

describe('ids para Stripe', () => {
  it('derivan de los ids de la base', () => {
    const id = '7de9284e-7e25-428d-95cc-9094ade9aef1';
    expect(transferGroupOf(id)).toBe(`contract_${id}`);
    expect(paymentIdempotencyKey(id)).toBe(`pi-${id}`);
  });
});
