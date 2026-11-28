import { eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { db } from '@/lib/server/db';
import { accounts } from '@/lib/server/db/generated/schema';
import { postSignInDestination } from '@/lib/server/onboarding';
import { pickSignupLocale } from '@/lib/domain/email-rules';
import { safeNextPath } from '@/lib/domain/safe-redirect';

// Return from Google (OAuth with PKCE). The browser that started the login holds the code
// verifier, so this always runs in the same browser.
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const next = safeNextPath(searchParams.get('next'));

  // Cancelled at Google or rejected by Supabase.
  if (searchParams.get('error')) redirect('/auth/error?reason=oauth_failed');

  const code = searchParams.get('code');
  if (!code) redirect('/auth/error?reason=missing_token');

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) redirect('/auth/error?reason=oauth_failed');
  const user = data.user;

  // First Google login: Google does not send our locale, so store the site's language
  // (cookie or browser) like the email sign-up does, for emails and the onboarding.
  if (!user.user_metadata?.locale) {
    const languages = (request.headers.get('accept-language') ?? '')
      .split(',')
      .map((part) => part.split(';')[0]!.trim())
      .filter(Boolean);
    const locale = pickSignupLocale(request.cookies.get('NEXT_LOCALE')?.value, languages);
    await supabase.auth.updateUser({ data: { locale } });
    await db.update(accounts).set({ preferredLocale: locale }).where(eq(accounts.id, user.id));
  }

  redirect(await postSignInDestination({ id: user.id, email: user.email }, next));
}
