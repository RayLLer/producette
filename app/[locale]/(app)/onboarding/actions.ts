'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/server/auth';
import { clientIp, clientUserAgent, completeOnboarding } from '@/lib/server/onboarding';
import { clearReferralCookie, readReferralClicks } from '@/lib/server/referral';
import { LEGAL_VERSIONS, normalizeDisplayName } from '@/lib/domain/onboarding';
import { safeNextPath } from '@/lib/domain/safe-redirect';

export type OnboardingResult = {
  ok: false;
  fieldErrors?: Partial<Record<'displayName' | 'acceptLegal' | 'adult', string>>;
  formError?: string;
};

// Error values are keys of messages/*.json → Onboarding.errors.
const Input = z.object({
  displayName: z.string().max(200),
  acceptLegal: z.literal('on').optional(),
  adult: z.literal('on').optional(),
  termsVersion: z.string(),
  privacyVersion: z.string(),
  adultVersion: z.string(),
  next: z.string().optional(),
});

export async function submitOnboarding(
  _prev: OnboardingResult | null,
  formData: FormData,
): Promise<OnboardingResult> {
  const viewer = await requireUser(); // 1. authentication

  const parsed = Input.safeParse(Object.fromEntries(formData)); // 2. validation
  if (!parsed.success) return { ok: false, formError: 'generic' };
  const data = parsed.data;

  // The user must have seen the versions in force (they may change while the form is open).
  if (
    data.termsVersion !== LEGAL_VERSIONS.terms ||
    data.privacyVersion !== LEGAL_VERSIONS.privacy ||
    data.adultVersion !== LEGAL_VERSIONS.adult
  ) {
    return { ok: false, formError: 'versionChanged' };
  }

  const displayName = normalizeDisplayName(data.displayName);
  const fieldErrors: OnboardingResult['fieldErrors'] = {};
  if (!displayName) fieldErrors.displayName = 'nameInvalid';
  if (!data.acceptLegal) fieldErrors.acceptLegal = 'acceptRequired';
  if (!data.adult) fieldErrors.adult = 'adultRequired';
  if (!displayName || Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };

  // 3. authorization: the user only writes their own acceptances and profile.
  const [requestHeaders, referralClicks] = await Promise.all([headers(), readReferralClicks()]);
  try {
    await completeOnboarding(viewer, {
      displayName,
      ip: clientIp(requestHeaders),
      userAgent: clientUserAgent(requestHeaders),
      referralClicks,
    });
  } catch (err) {
    console.error(`[onboarding] could not save (${err instanceof Error ? err.name : 'unknown'})`);
    return { ok: false, formError: 'generic' };
  }

  if (referralClicks.length > 0) await clearReferralCookie();
  redirect(safeNextPath(data.next));
}
