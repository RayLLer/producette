/**
 * Pago Protegido of a contract (N8 part 8b; alcance 138-140; decisions of 2026-12-28 and
 * 2027-01-02, alcance §5; docs/pagos.md).
 *
 * The Client pays price + 5% to Producette with a PaymentIntent of the platform (separate charges
 * and transfers: the Host's net is transferred at release, N9). Cards and the Apple Pay / Google
 * Pay wallets only. The webhook is the only thing that marks a payment; at the contract's 24 h,
 * sweep asks Stripe what happened (settleAtExpiry) so nobody pays for an expired contract.
 */

export const PAYMENT_STATUSES = ['pending', 'requires_action', 'processing', 'succeeded', 'canceled'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** The PaymentIntent statuses of Stripe (API 2026-11-18). */
export type IntentStatus =
  | 'requires_payment_method'
  | 'requires_confirmation'
  | 'requires_action'
  | 'processing'
  | 'requires_capture'
  | 'succeeded'
  | 'canceled';

/** How long sweep waits, after the contract's 24 h, for a payment that is still in progress. */
export const PAYMENT_GRACE_MINUTES = 30;
const GRACE_MS = PAYMENT_GRACE_MINUTES * 60_000;

/** Our status for a PaymentIntent status. */
export function paymentStatusFromIntent(status: IntentStatus): PaymentStatus {
  switch (status) {
    case 'requires_payment_method':
    case 'requires_confirmation':
      return 'pending';
    case 'requires_action':
      return 'requires_action';
    case 'succeeded':
      return 'succeeded';
    case 'canceled':
      return 'canceled';
    default:
      // processing, and requires_capture (never used: no manual capture).
      return 'processing';
  }
}

export type Settlement = 'paid' | 'wait' | 'cancel' | 'expire';

/**
 * What sweep does with a contract waiting for payment, from the PaymentIntent's status in Stripe
 * (decision of 2027-01-02):
 * - charged → the booking is paid, even if the webhook hasn't arrived yet;
 * - still processing or with 3-D Secure open → wait, up to PAYMENT_GRACE_MINUTES after the 24 h;
 * - otherwise → cancel the PaymentIntent (after that it can't be charged) and let it expire;
 * - no PaymentIntent, or already canceled → expire.
 * Before the 24 h nothing is decided (only a charge that already happened counts).
 */
export function settleAtExpiry(input: { intentStatus: IntentStatus | null; expiresAt: Date; now: Date }): Settlement {
  const { intentStatus, expiresAt, now } = input;
  if (intentStatus === 'succeeded') return 'paid';
  if (now.getTime() < expiresAt.getTime()) return 'wait';
  if (intentStatus === null || intentStatus === 'canceled') return 'expire';
  const inProgress = intentStatus === 'processing' || intentStatus === 'requires_action' || intentStatus === 'requires_capture';
  if (inProgress && now.getTime() < expiresAt.getTime() + GRACE_MS) return 'wait';
  return 'cancel';
}

/** When a contract waiting for payment is settled by sweep: the 24 h plus the grace. */
export function paymentDueAt(expiresAt: Date): Date {
  return new Date(expiresAt.getTime() + GRACE_MS);
}

/** Groups the charge and, at release (N9), the transfer to the Host. */
export const transferGroupOf = (contractId: string) => `contract_${contractId}`;

/** The PaymentIntent of one payment row: the same key returns the same PaymentIntent. */
export const paymentIdempotencyKey = (paymentId: string) => `pi-${paymentId}`;
