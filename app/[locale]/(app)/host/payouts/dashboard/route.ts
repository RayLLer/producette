import { NextResponse, type NextRequest } from 'next/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { expressDashboardLink, getHostState } from '@/lib/server/host';
import { stripeErrorCode } from '@/lib/server/stripe';

// "Abrir mi panel de Stripe" (Express dashboard) and its refresh_url. Login links are one-time:
// a fresh one on every click.
export async function GET(request: NextRequest, { params }: { params: Promise<{ locale: string }> }) {
  const locale = (await params).locale === 'en' ? 'en' : 'es';
  const viewer = await requireOnboardedUser();
  const state = await getHostState(viewer.id);
  const panel = new URL(`/${locale}/host`, request.url);
  if (!state.stripeAccountId || state.payouts === 'not_started') return NextResponse.redirect(panel);
  try {
    return NextResponse.redirect(await expressDashboardLink(state.stripeAccountId, locale));
  } catch (err) {
    console.error(`[host] could not create dashboard link (${stripeErrorCode(err)})`);
    panel.searchParams.set('payouts', 'error');
    return NextResponse.redirect(panel);
  }
}
