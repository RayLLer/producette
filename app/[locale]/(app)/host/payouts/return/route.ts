import { NextResponse, type NextRequest } from 'next/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { syncHostAccountNow } from '@/lib/server/host';
import { stripeErrorCode } from '@/lib/server/stripe';

// Stripe's return_url. Returning does not mean onboarding is complete: it reads the account
// from Stripe right away (the v2 webhook keeps it up to date afterwards) and shows the panel.
export async function GET(request: NextRequest, { params }: { params: Promise<{ locale: string }> }) {
  const locale = (await params).locale === 'en' ? 'en' : 'es';
  const viewer = await requireOnboardedUser();
  try {
    await syncHostAccountNow(viewer);
  } catch (err) {
    console.error(`[host] could not sync the account on return (${stripeErrorCode(err)})`);
  }
  const panel = new URL(`/${locale}/host`, request.url);
  panel.searchParams.set('payouts', 'returned');
  return NextResponse.redirect(panel);
}
