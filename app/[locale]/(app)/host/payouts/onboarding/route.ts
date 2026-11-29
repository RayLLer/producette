import { NextResponse, type NextRequest } from 'next/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { getHostState, onboardingLink } from '@/lib/server/host';
import { stripeErrorCode } from '@/lib/server/stripe';

// Stripe's refresh_url (the onboarding link expired or was already used) and "Continuar en
// Stripe" from the Host panel. Only opens a new link for an account that already exists: the
// account itself is created by the setUpPayouts action (POST), never by a GET.
export async function GET(request: NextRequest, { params }: { params: Promise<{ locale: string }> }) {
  const locale = (await params).locale === 'en' ? 'en' : 'es';
  const viewer = await requireOnboardedUser();
  const state = await getHostState(viewer.id);
  const panel = new URL(`/${locale}/host`, request.url);
  if (!state.stripeAccountId) return NextResponse.redirect(panel);
  try {
    return NextResponse.redirect(await onboardingLink(state.stripeAccountId, locale));
  } catch (err) {
    console.error(`[host] could not create onboarding link (${stripeErrorCode(err)})`);
    panel.searchParams.set('payouts', 'error');
    return NextResponse.redirect(panel);
  }
}
