import 'server-only';
import type Stripe from 'stripe';
import { and, asc, eq, inArray, lte } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import { contracts, contractSignatures, hostStripeAccounts, payments, quotes } from '@/lib/server/db/generated/schema';
import type { Viewer } from '@/lib/server/auth';
import { stripe, stripeErrorCode } from '@/lib/server/stripe';
import { ensureStripeCustomer } from '@/lib/server/stripe/customers';
import type { IncomingStripeEvent } from '@/lib/server/stripe/dispatch';
import { notify } from '@/lib/server/notifications';
import { contractPath, expireContract, verifiedIdentity, type ContractRow } from '@/lib/server/contracts';
import { JOB_BATCH_SIZE, type Job } from '@/lib/server/jobs/types';
import { cleanSignatureName, contractTransition, signatureNameError, type ContractStatus, type SignatureNameError } from '@/lib/domain/contracts';
import {
  paymentDueAt,
  paymentIdempotencyKey,
  paymentStatusFromIntent,
  settleAtExpiry,
  transferGroupOf,
  type IntentStatus,
  type PaymentStatus,
} from '@/lib/domain/payments';

// Pago Protegido of a contract (N8 part 8b; docs/pagos.md). The Client signs and pays in one step
// on the contract page: startClientPayment records their signature and the payment row in one
// transaction, then creates (or reuses) the PaymentIntent; the browser confirms it with the
// Payment Element. Only the webhook (handlePaymentIntentEvent) marks it paid; at the contract's
// 24 h, settleDuePayments asks Stripe what happened before letting it expire.

type Conn = Tx | typeof db;
type PaymentRow = typeof payments.$inferSelect;

/**
 * Cards only: Apple Pay and Google Pay are card wallets and appear with it (decision of
 * 2027-01-02: no bank debits). The card is kept for later charges the Client confirms in the web
 * (N9), so on_session. The Payment Element in the browser must use the same two settings.
 */
export const PAYMENT_METHOD_TYPES = ['card'] as const;
export const SETUP_FUTURE_USAGE = 'on_session' as const;

export type StartPaymentError =
  | 'notFound'
  | 'notYourTurn'
  | 'expired'
  | 'paid'
  | 'notReady'
  | 'notVerified'
  | 'hostNotReady'
  | 'agree'
  | SignatureNameError;

/**
 * "Firmar y pagar" of the Client (alcance 133, 138; decisions of 2026-12-28). While the contract
 * waits for them: records their signature (typed name, date, IP, browser, identity check, PDF
 * hash) and the payment row with the amounts frozen from the quote, in one transaction; then the
 * PaymentIntent. If they already signed (a declined card, a closed tab), it only returns the same
 * PaymentIntent again. Refused if the Host can't receive transfers yet (alcance, 13 de diciembre).
 * Returns the client secret for the Payment Element: never an amount decided by the browser.
 */
export async function startClientPayment(
  viewer: Viewer,
  contractId: string,
  input: { name: string; agree: boolean; ip: string | null; userAgent: string | null },
  conn: Conn = db,
  now = new Date(),
): Promise<{ ok: true; clientSecret: string; amountCents: number } | { ok: false; error: StartPaymentError }> {
  const prepared = await conn.transaction(async (tx) => {
    const [c] = await tx.select().from(contracts).where(eq(contracts.id, contractId)).for('update');
    if (!c || c.clientUserId !== viewer.id) return { ok: false as const, error: 'notFound' as const };
    const status = c.status as ContractStatus;
    if (status === 'paid') return { ok: false as const, error: 'paid' as const };
    if (status === 'expired' || new Date(c.expiresAt).getTime() <= now.getTime()) return { ok: false as const, error: 'expired' as const };
    if (status !== 'awaiting_client' && status !== 'awaiting_payment') return { ok: false as const, error: 'notYourTurn' as const };
    if (!c.sha256) return { ok: false as const, error: 'notReady' as const };

    const [host] = await tx.select({ transfers: hostStripeAccounts.transfersStatus }).from(hostStripeAccounts).where(eq(hostStripeAccounts.userId, c.hostUserId));
    if (host?.transfers !== 'active') return { ok: false as const, error: 'hostNotReady' as const };

    if (status === 'awaiting_client') {
      const nameError = signatureNameError(input.name);
      if (nameError) return { ok: false as const, error: nameError };
      if (!input.agree) return { ok: false as const, error: 'agree' as const };
      const identity = await verifiedIdentity(tx, viewer.id);
      if (!identity) return { ok: false as const, error: 'notVerified' as const };
      const next = contractTransition(status, 'clientSign', 'client');
      if (!next) return { ok: false as const, error: 'notYourTurn' as const };
      const at = now.toISOString();
      await tx.insert(contractSignatures).values({
        contractId: c.id,
        party: 'client',
        userId: viewer.id,
        method: 'click',
        signedName: cleanSignatureName(input.name),
        signedAt: at,
        ip: input.ip,
        userAgent: input.userAgent?.slice(0, 500) ?? null,
        identityVerificationId: identity,
        pdfSha256: c.sha256,
      });
      await tx.update(contracts).set({ status: next, clientSignedAt: at }).where(eq(contracts.id, c.id));
    }

    const [existing] = await tx.select().from(payments).where(eq(payments.contractId, c.id));
    if (existing) return { ok: true as const, payment: existing };
    const [q] = await tx.select().from(quotes).where(eq(quotes.id, c.quoteId));
    if (!q) throw new Error('contract_quote_missing');
    // Written before calling Stripe: its id derives the idempotency key.
    const [created] = await tx
      .insert(payments)
      .values({
        contractId: c.id,
        quoteId: q.id,
        clientUserId: c.clientUserId,
        hostUserId: c.hostUserId,
        amountCents: q.clientTotalCents,
        priceCents: q.priceCents,
        clientFeeCents: q.clientFeeCents,
        platformFeeCents: q.platformFeeCents,
        hostNetCents: q.hostNetCents,
        transferGroup: transferGroupOf(c.id),
      })
      .returning();
    if (!created) throw new Error('payment_not_created');
    return { ok: true as const, payment: created };
  });
  if (!prepared.ok) return prepared;

  const intent = await paymentIntentOf(viewer, prepared.payment, conn);
  if (intent.status === 'succeeded') return { ok: false, error: 'paid' };
  if (intent.status === 'canceled') return { ok: false, error: 'expired' };
  if (!intent.client_secret) throw new Error('payment_intent_without_secret');
  return { ok: true, clientSecret: intent.client_secret, amountCents: prepared.payment.amountCents };
}

/** The payment's PaymentIntent: the stored one, or a new one (same key → same PaymentIntent). */
async function paymentIntentOf(viewer: Viewer, payment: PaymentRow, conn: Conn): Promise<Stripe.PaymentIntent> {
  if (payment.stripePaymentIntentId) return stripe.paymentIntents.retrieve(payment.stripePaymentIntentId);
  const customer = await ensureStripeCustomer(viewer, conn);
  const intent = await stripe.paymentIntents.create(
    {
      amount: payment.amountCents,
      currency: 'usd',
      customer,
      allowed_payment_method_types: [...PAYMENT_METHOD_TYPES],
      setup_future_usage: SETUP_FUTURE_USAGE,
      transfer_group: payment.transferGroup,
      // Ids only: no names, emails or addresses go to Stripe metadata.
      metadata: { contract_id: payment.contractId, payment_id: payment.id, quote_id: payment.quoteId },
      description: `Producette · ${payment.contractId.slice(0, 8).toUpperCase()}`,
    },
    { idempotencyKey: paymentIdempotencyKey(payment.id) },
  );
  await conn
    .update(payments)
    .set({ stripePaymentIntentId: intent.id, stripeCustomerId: customer, updatedAt: new Date().toISOString() })
    .where(eq(payments.id, payment.id));
  return intent;
}

// ── Webhook ──────────────────────────────────────────────────────────────────

/**
 * payment_intent.* (through lib/server/stripe/dispatch.ts, idempotent): keeps the payment row in
 * step with Stripe and, on payment_intent.succeeded, marks the booking paid. A PaymentIntent
 * Producette didn't create is ignored. Events may arrive out of order: a finished payment
 * (succeeded or canceled) never moves back.
 */
export async function handlePaymentIntentEvent(event: IncomingStripeEvent, tx: Tx): Promise<void> {
  const intent = (event.payload as { data?: { object?: Stripe.PaymentIntent } }).data?.object;
  if (!intent?.id) throw new Error('payment_event_without_intent');
  await applyIntent(tx, intent, new Date());
}

/** Applies a PaymentIntent as Stripe reports it (webhook or sweep). */
async function applyIntent(tx: Tx, intent: Stripe.PaymentIntent, now: Date): Promise<void> {
  const [payment] = await tx.select().from(payments).where(eq(payments.stripePaymentIntentId, intent.id)).for('update');
  if (!payment || intent.metadata?.payment_id !== payment.id) return;
  const current = payment.status as PaymentStatus;
  if (current === 'succeeded' || current === 'canceled') return;
  const status = paymentStatusFromIntent(intent.status as IntentStatus);
  const at = now.toISOString();
  if (status === 'succeeded') return markPaid(tx, payment, intent, now);
  await tx
    .update(payments)
    .set({
      status,
      updatedAt: at,
      canceledAt: status === 'canceled' ? at : null,
      // Short code of the last decline (card_declined, insufficient_funds…): no personal data.
      lastErrorCode: intent.last_payment_error ? (intent.last_payment_error.decline_code ?? intent.last_payment_error.code ?? 'declined') : payment.lastErrorCode,
    })
    .where(eq(payments.id, payment.id));
}

const idOf = (value: string | { id: string } | null | undefined) => (typeof value === 'string' ? value : (value?.id ?? null));

/**
 * The charge went through: the payment is stored with its charge (the source_transaction of the
 * release, N9) and the saved card; the contract is paid and its quote Convertida; both get a
 * notice with email (through email_outbox, in this transaction).
 */
async function markPaid(tx: Tx, payment: PaymentRow, intent: Stripe.PaymentIntent, now: Date): Promise<void> {
  const at = now.toISOString();
  await tx
    .update(payments)
    .set({
      status: 'succeeded',
      succeededAt: at,
      updatedAt: at,
      stripeChargeId: idOf(intent.latest_charge),
      stripePaymentMethodId: idOf(intent.payment_method),
      lastErrorCode: null,
    })
    .where(eq(payments.id, payment.id));
  const [c] = await tx.select().from(contracts).where(eq(contracts.id, payment.contractId)).for('update');
  if (!c) throw new Error('payment_contract_missing');
  const next = contractTransition(c.status as ContractStatus, 'pay', 'system');
  if (!next) {
    // Can't happen by construction: sweep cancels the PaymentIntent before a contract expires.
    // Kept as succeeded for the panel (N11) to refund; only ids in the log.
    console.error(`[payments] charge for contract ${c.id} in status ${c.status}`);
    return;
  }
  await tx.update(contracts).set({ status: next, paidAt: at }).where(eq(contracts.id, c.id));
  const [q] = await tx
    .update(quotes)
    .set({ status: 'converted', closedAt: at })
    .where(and(eq(quotes.id, c.quoteId), eq(quotes.status, 'accepted')))
    .returning({ title: quotes.title });
  const title = q?.title ?? (await tx.select({ title: quotes.title }).from(quotes).where(eq(quotes.id, c.quoteId)))[0]?.title ?? '';
  await notify(tx, { userId: c.clientUserId, kind: 'contract-paid', params: { title }, link: contractPath(c.id), email: true });
  await notify(tx, { userId: c.hostUserId, kind: 'contract-paid-host', params: { title }, link: contractPath(c.id), email: true });
}

export const PAYMENT_INTENT_EVENTS = [
  'payment_intent.succeeded',
  'payment_intent.processing',
  'payment_intent.requires_action',
  'payment_intent.payment_failed',
  'payment_intent.canceled',
] as const;

// ── At the 24 h (sweep) ──────────────────────────────────────────────────────

/**
 * Contracts waiting for payment past their 24 h (decision of 2027-01-02): Stripe is asked about
 * each PaymentIntent. Charged → paid now (the webhook then changes nothing). Still processing or
 * with 3-D Secure open → waits, up to 30 min more. Otherwise the PaymentIntent is canceled first
 * (after that it can't be charged) and the contract expires like any other. Network calls happen
 * outside the transactions; each contract is applied with its row locked.
 */
export async function settleDuePayments(now = new Date(), conn: Conn = db): Promise<number> {
  const due = await conn
    .select({ c: contracts, p: payments })
    .from(contracts)
    .leftJoin(payments, eq(payments.contractId, contracts.id))
    .where(and(eq(contracts.status, 'awaiting_payment'), lte(contracts.expiresAt, now.toISOString())))
    .orderBy(asc(contracts.expiresAt))
    .limit(JOB_BATCH_SIZE);

  let settled = 0;
  for (const { c, p } of due) {
    try {
      if (await settleOne(c, p, now, conn)) settled++;
    } catch (err) {
      // One failing contract doesn't stop the others; sweep tries again next minute.
      console.error(`[payments] could not settle contract ${c.id} (${stripeErrorCode(err)})`);
    }
  }
  return settled;
}

async function settleOne(c: ContractRow, p: PaymentRow | null, now: Date, conn: Conn): Promise<boolean> {
  // Signed a moment before the 24 h and its PaymentIntent is still being created: same grace.
  if (p && !p.stripePaymentIntentId && now.getTime() < paymentDueAt(new Date(c.expiresAt)).getTime()) return false;
  let intent = p?.stripePaymentIntentId ? await stripe.paymentIntents.retrieve(p.stripePaymentIntentId) : null;
  let decision = settleAtExpiry({ intentStatus: (intent?.status as IntentStatus | undefined) ?? null, expiresAt: new Date(c.expiresAt), now });
  if (decision === 'wait') return false;
  if (decision === 'cancel' && intent && p) {
    try {
      intent = await stripe.paymentIntents.cancel(intent.id, { cancellation_reason: 'abandoned' }, { idempotencyKey: `pi-cancel-${p.id}` });
    } catch {
      // It may have been charged a moment ago: ask again.
      intent = await stripe.paymentIntents.retrieve(intent.id);
      if (intent.status !== 'succeeded' && intent.status !== 'canceled') throw new Error('payment_intent_not_canceled');
    }
    decision = intent.status === 'succeeded' ? 'paid' : 'expire';
  }
  return conn.transaction(async (tx) => {
    // Another sweep holding it is settling it: skip (its Stripe calls are idempotent anyway).
    const [locked] = await tx.select().from(contracts).where(eq(contracts.id, c.id)).for('update', { skipLocked: true });
    if (!locked || locked.status !== 'awaiting_payment') return false;
    if (intent) await applyIntent(tx, intent, now);
    if (decision === 'paid') return true;
    return expireContract(tx, locked, now, inArray(contracts.status, ['awaiting_payment']));
  });
}

export const settleDuePaymentsJob: Job = { name: 'settle-payments', run: () => settleDuePayments() };
