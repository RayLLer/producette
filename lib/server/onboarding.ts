import 'server-only';
import { cache } from 'react';
import { isIP } from 'node:net';
import { and, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { db } from '@/lib/server/db';
import { accounts, legalAcceptances, profiles } from '@/lib/server/db/generated/schema';
import { requireUser, type Viewer } from '@/lib/server/auth';
import { ensureStripeCustomer } from '@/lib/server/stripe/customers';
import { stripeErrorCode } from '@/lib/server/stripe';
import { applyReferral } from '@/lib/server/referral';
import type { ReferralClick } from '@/lib/domain/referral';
import {
  LEGAL_VERSIONS,
  missingAcceptances,
  normalizeDisplayName,
  type LegalDocument,
} from '@/lib/domain/onboarding';

export interface OnboardingState {
  missing: LegalDocument[];
  displayName: string | null;
  locale: 'es' | 'en';
  complete: boolean;
}

// Read once per request (layout, page and action may all ask) and in parallel.
export const getOnboardingState = cache(async (userId: string): Promise<OnboardingState> => {
  const [[account], accepted, [profile]] = await Promise.all([
    db.select({ locale: accounts.preferredLocale }).from(accounts).where(eq(accounts.id, userId)),
    db
      .select({ document: legalAcceptances.document, version: legalAcceptances.version })
      .from(legalAcceptances)
      .where(eq(legalAcceptances.userId, userId)),
    db
      .select({ displayName: profiles.displayName })
      .from(profiles)
      .where(and(eq(profiles.userId, userId), eq(profiles.segment, 'client'))),
  ]);

  const missing = missingAcceptances(accepted);
  const displayName = profile?.displayName ?? null;
  return {
    missing,
    displayName,
    locale: account?.locale === 'en' ? 'en' : 'es',
    complete: missing.length === 0 && normalizeDisplayName(displayName) !== null,
  };
});

/**
 * Records the accepted documents (the versions in force) and the Client display name in one
 * transaction, and on the first onboarding ties the account to the Host whose link it came from. Existing acceptances of the same version are left untouched (the table is
 * insert-only evidence).
 */
export async function completeOnboarding(
  viewer: Viewer,
  input: { displayName: string; ip: string | null; userAgent: string | null; referralClicks?: ReferralClick[] },
): Promise<void> {
  await db.transaction(async (tx) => {
    // Before the acceptances: the Host's link only counts on the first onboarding.
    await applyReferral(tx, viewer.id, input.referralClicks ?? []);

    await tx
      .insert(legalAcceptances)
      .values(
        (Object.keys(LEGAL_VERSIONS) as LegalDocument[]).map((document) => ({
          userId: viewer.id,
          document,
          version: LEGAL_VERSIONS[document],
          ip: input.ip,
          userAgent: input.userAgent,
        })),
      )
      .onConflictDoNothing({
        target: [legalAcceptances.userId, legalAcceptances.document, legalAcceptances.version],
      });

    await tx
      .update(profiles)
      .set({ displayName: input.displayName })
      .where(and(eq(profiles.userId, viewer.id), eq(profiles.segment, 'client')));
  });
}

/**
 * Where to send a user who just signed in (email confirmation, Google, password login):
 * creates the Stripe customer if missing (a Stripe outage never blocks sign-in) and sends
 * them to the onboarding while it is incomplete. `next` must already be a safe path.
 */
export async function postSignInDestination(viewer: Viewer, next: string): Promise<string> {
  try {
    await ensureStripeCustomer(viewer);
  } catch (err) {
    console.error(`[stripe] ensureStripeCustomer failed after sign-in (${stripeErrorCode(err)})`);
  }
  const state = await getOnboardingState(viewer.id);
  if (state.complete) return next;
  return `/${state.locale}/onboarding?next=${encodeURIComponent(next)}`;
}

/** For pages and actions that need a fully onboarded user (accepted current versions). */
export async function requireOnboardedUser(): Promise<Viewer> {
  const viewer = await requireUser();
  const state = await getOnboardingState(viewer.id);
  if (!state.complete) redirect(`/${state.locale}/onboarding`);
  return viewer;
}

/** First IP of x-forwarded-for (set by Vercel), if it is a valid address. */
export function clientIp(headers: Headers): string | null {
  const candidate =
    headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? headers.get('x-real-ip')?.trim() ?? '';
  return isIP(candidate) ? candidate : null;
}

export function clientUserAgent(headers: Headers): string | null {
  const ua = headers.get('user-agent');
  return ua ? ua.slice(0, 512) : null;
}
