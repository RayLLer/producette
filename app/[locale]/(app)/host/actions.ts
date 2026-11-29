'use server';

import { redirect } from 'next/navigation';
import { getLocale } from 'next-intl/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { ensureHostStripeAccount, getHostState, onboardingLink } from '@/lib/server/host';
import { stripeErrorCode } from '@/lib/server/stripe';

export type SetUpPayoutsResult = { ok: false; error: 'startError' } | null;

/** "Configurar cobros": creates the Host's Stripe account (once) and opens Stripe's onboarding. */
export async function setUpPayouts(): Promise<SetUpPayoutsResult> {
  const viewer = await requireOnboardedUser();
  const locale = (await getLocale()) === 'en' ? 'en' : 'es';
  const state = await getHostState(viewer.id);
  if (!state.hasHostProfile) redirect(`/${locale}/become-a-host`);

  let url: string;
  try {
    const accountId = await ensureHostStripeAccount(viewer, locale);
    url = await onboardingLink(accountId, locale);
  } catch (err) {
    console.error(`[host] could not start payouts onboarding (${stripeErrorCode(err)})`);
    return { ok: false, error: 'startError' };
  }
  redirect(url);
}
