'use server';

import { redirect } from 'next/navigation';
import { getLocale } from 'next-intl/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { startIdentityVerification } from '@/lib/server/identity';
import { stripeErrorCode } from '@/lib/server/stripe';

export type StartVerificationResult = { ok: false; error: 'startError' } | null;

/** Opens Stripe's verification page (or reports that it is already verified / in review). */
export async function startVerification(): Promise<StartVerificationResult> {
  const viewer = await requireOnboardedUser();
  const locale = (await getLocale()) === 'en' ? 'en' : 'es';

  let url: string | null = null;
  try {
    const result = await startIdentityVerification(viewer, locale);
    if (result.kind === 'redirect') url = result.url;
  } catch (err) {
    console.error(`[identity] could not start verification (${stripeErrorCode(err)})`);
    return { ok: false, error: 'startError' };
  }
  // Stripe's hosted page; it returns to /account/verification when the person finishes.
  redirect(url ?? `/${locale}/account/verification`);
}
