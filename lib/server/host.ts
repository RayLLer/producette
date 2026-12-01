import 'server-only';
import { cache } from 'react';
import { and, eq, sql } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import { accounts, hostStripeAccounts, profiles } from '@/lib/server/db/generated/schema';
import { stripe } from '@/lib/server/stripe';
import { notify } from '@/lib/server/notifications';
import { hostAccountStatus } from '@/lib/server/stripe/account-status';
import { payoutNotification, payoutsState, type PayoutsState } from '@/lib/domain/host-payouts';
import type { Viewer } from '@/lib/server/auth';
import { newReferralCode } from '@/lib/server/referral';

export interface HostState {
  hasHostProfile: boolean;
  displayName: string | null;
  stripeAccountId: string | null;
  payouts: PayoutsState;
}

/** The viewer's Host profile and payout status (once per request). */
export const getHostState = cache(async (userId: string): Promise<HostState> => {
  const [[host], [account]] = await Promise.all([
    db
      .select({ displayName: profiles.displayName })
      .from(profiles)
      .where(and(eq(profiles.userId, userId), eq(profiles.segment, 'host'))),
    db
      .select({
        stripeAccountId: hostStripeAccounts.stripeAccountId,
        transfersStatus: hostStripeAccounts.transfersStatus,
        requirementsStatus: hostStripeAccounts.requirementsStatus,
      })
      .from(hostStripeAccounts)
      .where(eq(hostStripeAccounts.userId, userId)),
  ]);
  return {
    hasHostProfile: Boolean(host),
    displayName: host?.displayName ?? null,
    stripeAccountId: account?.stripeAccountId ?? null,
    payouts: payoutsState(account ?? null),
  };
});

/**
 * "Activar Modo Host" (alcance 57): creates the Host profile, named like the Client profile,
 * and switches the account to Host mode. Idempotent. The Stripe account is created later, when
 * the Host sets up payouts.
 */
export async function activateHostMode(viewer: Viewer): Promise<void> {
  // A new code per attempt: a clash on the unique referral_code (very unlikely) retries.
  for (let attempt = 1; ; attempt++) {
    try {
      return await activateOnce(viewer);
    } catch (err) {
      if (attempt >= 3 || !isReferralCodeClash(err)) throw err;
    }
  }
}

function isReferralCodeClash(err: unknown): boolean {
  const cause = (err as { cause?: { code?: string; constraint?: string } })?.cause ?? (err as { code?: string; constraint?: string });
  return cause?.code === '23505' && cause.constraint === 'profiles_referral_code_key';
}

async function activateOnce(viewer: Viewer): Promise<void> {
  await db.transaction(async (tx) => {
    const [client] = await tx
      .select({ displayName: profiles.displayName })
      .from(profiles)
      .where(and(eq(profiles.userId, viewer.id), eq(profiles.segment, 'client')));
    await tx
      .insert(profiles)
      .values({
        userId: viewer.id,
        segment: 'host',
        displayName: client?.displayName ?? null,
        referralCode: newReferralCode(),
      })
      .onConflictDoNothing({ target: [profiles.userId, profiles.segment] });
    await tx.update(accounts).set({ activeMode: 'host' }).where(eq(accounts.id, viewer.id));
  });
}

/**
 * The Host's Stripe account (Accounts v2: recipient configuration, Express dashboard, the
 * platform collects fees and covers losses). Created once; the idempotency key comes from the
 * user id, so concurrent clicks return the same account. Never type: 'express' (v1).
 */
export async function ensureHostStripeAccount(viewer: Viewer, locale: 'es' | 'en'): Promise<string> {
  const state = await getHostState(viewer.id);
  if (!state.hasHostProfile) throw new Error('not_a_host');
  if (state.stripeAccountId) return state.stripeAccountId;

  const account = await stripe.v2.core.accounts.create(
    {
      contact_email: viewer.email,
      display_name: state.displayName ?? undefined,
      dashboard: 'express',
      identity: { country: 'us' },
      configuration: {
        recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } },
      },
      defaults: {
        currency: 'usd',
        locales: [locale],
        responsibilities: { fees_collector: 'application', losses_collector: 'application' },
      },
      metadata: { user_id: viewer.id },
    },
    { idempotencyKey: `host-account-${viewer.id}` },
  );

  await db
    .insert(hostStripeAccounts)
    .values({ userId: viewer.id, stripeAccountId: account.id })
    .onConflictDoNothing({ target: hostStripeAccounts.userId });
  const [saved] = await db
    .select({ id: hostStripeAccounts.stripeAccountId })
    .from(hostStripeAccounts)
    .where(eq(hostStripeAccounts.userId, viewer.id));
  if (!saved) throw new Error('host_account_not_saved');
  return saved.id;
}

/** One-time links: create them at click time, never store them. */
export async function onboardingLink(accountId: string, locale: 'es' | 'en'): Promise<string> {
  const base = process.env.NEXT_PUBLIC_SITE_URL;
  const link = await stripe.v2.core.accountLinks.create({
    account: accountId,
    use_case: {
      type: 'account_onboarding',
      account_onboarding: {
        refresh_url: `${base}/${locale}/host/payouts/onboarding`,
        return_url: `${base}/${locale}/host/payouts/return`,
      },
    },
  });
  return link.url;
}

export async function expressDashboardLink(accountId: string, locale: 'es' | 'en'): Promise<string> {
  const base = process.env.NEXT_PUBLIC_SITE_URL;
  const link = await stripe.v2.core.accountLinks.create({
    account: accountId,
    use_case: { type: 'account_dashboard', account_dashboard: { refresh_url: `${base}/${locale}/host/payouts/dashboard` } },
  });
  return link.url;
}

/**
 * Applies the current Stripe status of a Host account and notifies the Host when payouts become
 * ready or need data. Shared by the v2 webhook and the return from Stripe's onboarding.
 */
export async function applyHostAccountStatus(
  tx: Tx,
  accountId: string,
  account: Parameters<typeof hostAccountStatus>[0],
): Promise<void> {
  const [row] = await tx
    .select({
      userId: hostStripeAccounts.userId,
      transfersStatus: hostStripeAccounts.transfersStatus,
      requirementsStatus: hostStripeAccounts.requirementsStatus,
    })
    .from(hostStripeAccounts)
    .where(eq(hostStripeAccounts.stripeAccountId, accountId))
    .for('update');
  if (!row) return; // an account no Host owns (e.g. created by stripe trigger)

  const next = hostAccountStatus(account);
  await tx
    .update(hostStripeAccounts)
    .set({ ...next, stripeSyncedAt: sql`now()` })
    .where(eq(hostStripeAccounts.stripeAccountId, accountId));

  const kind = payoutNotification(payoutsState(row), payoutsState(next));
  if (kind) await notify(tx, { userId: row.userId, kind, link: '/host', email: true });
}

/** Reads the account from Stripe right away (the webhook may arrive a bit later). */
export async function syncHostAccountNow(viewer: Viewer): Promise<void> {
  const state = await getHostState(viewer.id);
  if (!state.stripeAccountId) return;
  const account = await stripe.v2.core.accounts.retrieve(state.stripeAccountId, {
    include: ['configuration.recipient', 'requirements'],
  });
  await db.transaction((tx) => applyHostAccountStatus(tx, state.stripeAccountId!, account));
}
