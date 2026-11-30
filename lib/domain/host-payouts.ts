/**
 * Payout status of a Host's Stripe account (Accounts v2, recipient configuration), as the Host
 * sees it in the Host panel (docs/modo-host.md). Money only moves on stripe_transfers = active.
 */
export type PayoutsState = 'not_started' | 'in_progress' | 'action_needed' | 'ready' | 'rejected';

export function payoutsState(
  account: { transfersStatus: string; requirementsStatus: string | null } | null,
): PayoutsState {
  if (!account) return 'not_started';
  if (account.transfersStatus === 'rejected' || account.transfersStatus === 'unsupported') return 'rejected';
  if (account.requirementsStatus === 'past_due' || account.requirementsStatus === 'currently_due') return 'action_needed';
  if (account.transfersStatus === 'restricted') return 'action_needed';
  if (account.transfersStatus === 'active') return 'ready';
  return 'in_progress';
}

/** Notification for a change of state: only when payouts become ready or need the Host. */
export function payoutNotification(
  previous: PayoutsState,
  next: PayoutsState,
): 'host-payouts-ready' | 'host-payouts-action-needed' | null {
  if (previous === next) return null;
  if (next === 'ready') return 'host-payouts-ready';
  if (next === 'action_needed') return 'host-payouts-action-needed';
  return null;
}
