/**
 * Contracts (N8; alcance 128-136, 302-307; decisions of 2026-12-28, alcance §5; docs/contratos.md).
 *
 * A contract is generated when a quote (or counter-offer) is accepted, or by Reserva Inmediata.
 * The Host signs first; then the Client signs and pays in one step (8b). With Reserva Inmediata
 * the Host's signature is recorded from their advance consent, so it starts waiting for the
 * Client. Unsigned or unpaid, it expires (deadlines in lib/domain/deadlines.ts).
 */

import { paymentDueAt } from './payments';

export const CONTRACT_STATUSES = ['awaiting_host', 'awaiting_client', 'awaiting_payment', 'paid', 'expired'] as const;
export type ContractStatus = (typeof CONTRACT_STATUSES)[number];

export type ContractEvent = 'hostSign' | 'clientSign' | 'pay' | 'expire';
export type ContractActor = 'host' | 'client' | 'system';

const OPEN: readonly ContractStatus[] = ['awaiting_host', 'awaiting_client', 'awaiting_payment'];

const RULES: Record<ContractEvent, { from: readonly ContractStatus[]; to: ContractStatus; actor: ContractActor }> = {
  hostSign: { from: ['awaiting_host'], to: 'awaiting_client', actor: 'host' },
  clientSign: { from: ['awaiting_client'], to: 'awaiting_payment', actor: 'client' },
  // The payment is confirmed by the Stripe webhook only (CLAUDE.md → Dinero).
  pay: { from: ['awaiting_payment'], to: 'paid', actor: 'system' },
  expire: { from: OPEN, to: 'expired', actor: 'system' },
};

/** The status after `event`, or null if that actor can't do it now. */
export function contractTransition(status: ContractStatus, event: ContractEvent, actor: ContractActor): ContractStatus | null {
  const rule = RULES[event];
  if (rule.actor !== actor || !rule.from.includes(status)) return null;
  return rule.to;
}

/** Still waiting for a signature or the payment: it holds the hours and can expire. */
export function isOpenContract(status: ContractStatus): boolean {
  return OPEN.includes(status);
}

/**
 * When an open contract expires now: while it waits for the Host, at the Host's 12 h; after that,
 * at the 24 h (waiting for payment, at most 30 min later). Both dates are stored on the row when it is generated (contractDeadlines).
 */
export function contractDueAt(c: { status: ContractStatus; hostSignDueAt: Date; expiresAt: Date }): Date | null {
  if (c.status === 'awaiting_host') return c.hostSignDueAt;
  // A payment may be in progress at the 24 h: sweep asks Stripe first (settleAtExpiry).
  if (c.status === 'awaiting_payment') return paymentDueAt(c.expiresAt);
  return isOpenContract(c.status) ? c.expiresAt : null;
}

// ── Language (alcance 134; decision of 2026-12-28) ───────────────────────────

export type ContractLanguage = 'es' | 'en' | 'bilingual';

/** The language of both parties, or bilingual if they differ. */
export function contractLanguage(client: 'es' | 'en', host: 'es' | 'en'): ContractLanguage {
  return client === host ? client : 'bilingual';
}

/** In a bilingual contract the English version prevails (Florida jurisdiction; pending lawyer review). */
export const PREVAILING_LANGUAGE = 'en' as const;

// ── Signature ────────────────────────────────────────────────────────────────

/** "Firmar y aceptar" records the signer's name as they type it (alcance 133). */
export const SIGNATURE_NAME_MAX = 120;

export type SignatureNameError = 'required' | 'fullName' | 'tooLong';

/** First and last name, at least two words. */
export function signatureNameError(name: string): SignatureNameError | null {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) return 'required';
  if (clean.length > SIGNATURE_NAME_MAX) return 'tooLong';
  if (clean.split(' ').length < 2) return 'fullName';
  return null;
}

/** The name as it is stored: trimmed, single spaces. */
export function cleanSignatureName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}
