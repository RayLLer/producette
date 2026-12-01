import { NextResponse, type NextRequest } from 'next/server';
import { findHostByReferralCode } from '@/lib/server/referral';
import { REFERRAL_COOKIE, REFERRAL_COOKIE_MAX_AGE, encodeReferralCookie } from '@/lib/domain/referral';

// The Host's own link (/r/<code>; the proxy adds the visitor's language). It remembers the click
// for 30 days in this browser (the last link opened wins) and lands on the sign-up page, which
// shows "Te invitó {Host}". An unknown code leaves any earlier click untouched.
export async function GET(request: NextRequest, { params }: { params: Promise<{ locale: string; code: string }> }) {
  const { locale: raw, code } = await params;
  const locale = raw === 'en' ? 'en' : 'es';
  const response = NextResponse.redirect(new URL(`/${locale}/sign-up`, request.url));
  const host = await findHostByReferralCode(code.toLowerCase());
  if (host) {
    response.cookies.set(REFERRAL_COOKIE, encodeReferralCookie({ code: code.toLowerCase(), clickedAt: new Date() }), {
      httpOnly: true,
      sameSite: 'lax',
      secure: request.nextUrl.protocol === 'https:',
      path: '/',
      maxAge: REFERRAL_COOKIE_MAX_AGE,
    });
  }
  return response;
}
