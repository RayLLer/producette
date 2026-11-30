import { describe, expect, it } from 'vitest';
import { payoutNotification, payoutsState } from './host-payouts';

describe('payoutsState: qué ve el Host sobre sus cobros', () => {
  it('sin cuenta de Stripe todavía', () => {
    expect(payoutsState(null)).toBe('not_started');
  });

  it('lista para recibir transferencias', () => {
    expect(payoutsState({ transfersStatus: 'active', requirementsStatus: null })).toBe('ready');
    // eventually_due: still ready, Stripe will ask later
    expect(payoutsState({ transfersStatus: 'active', requirementsStatus: 'eventually_due' })).toBe('ready');
  });

  it('Stripe pide datos pendientes o vencidos', () => {
    expect(payoutsState({ transfersStatus: 'pending', requirementsStatus: 'currently_due' })).toBe('action_needed');
    expect(payoutsState({ transfersStatus: 'active', requirementsStatus: 'past_due' })).toBe('action_needed');
    expect(payoutsState({ transfersStatus: 'restricted', requirementsStatus: null })).toBe('action_needed');
  });

  it('en revisión o sin terminar', () => {
    expect(payoutsState({ transfersStatus: 'pending', requirementsStatus: null })).toBe('in_progress');
  });

  it('rechazada o no disponible', () => {
    expect(payoutsState({ transfersStatus: 'rejected', requirementsStatus: null })).toBe('rejected');
    expect(payoutsState({ transfersStatus: 'unsupported', requirementsStatus: null })).toBe('rejected');
  });
});

describe('payoutNotification: avisar solo cuando cambia algo que importa', () => {
  it('pasar a lista avisa una vez', () => {
    expect(payoutNotification('in_progress', 'ready')).toBe('host-payouts-ready');
    expect(payoutNotification('action_needed', 'ready')).toBe('host-payouts-ready');
    expect(payoutNotification('ready', 'ready')).toBeNull();
  });

  it('pasar a "faltan datos" avisa una vez', () => {
    expect(payoutNotification('ready', 'action_needed')).toBe('host-payouts-action-needed');
    expect(payoutNotification('in_progress', 'action_needed')).toBe('host-payouts-action-needed');
    expect(payoutNotification('action_needed', 'action_needed')).toBeNull();
  });

  it('otros cambios no avisan', () => {
    expect(payoutNotification('not_started', 'in_progress')).toBeNull();
    expect(payoutNotification('in_progress', 'rejected')).toBeNull();
  });
});
