import { createClient } from '@/lib/supabase/server';
import { safeNextPath } from '@/lib/domain/safe-redirect';
import { authErrorReason } from '@/lib/domain/auth-errors';
import { type EmailOtpType, type User } from '@supabase/supabase-js';
import { postSignInDestination } from '@/lib/server/onboarding';
import { requestLocale } from '@/lib/server/request-locale';
import { redirect } from 'next/navigation';
import { type NextRequest } from 'next/server';

// Handles both email link styles: token_hash (our Auth templates, works on any device)
// and code (default Supabase template with PKCE; only works in the browser that signed up).
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const locale = await requestLocale();

  // Supabase rejected the link before redirecting here (expired or already used).
  const supabaseError = searchParams.get('error_code');
  if (supabaseError) {
    redirect(`/${locale}/auth-error?reason=${authErrorReason(supabaseError)}`);
  }

  const tokenHash = searchParams.get('token_hash');
  const type = searchParams.get('type') as EmailOtpType | null;
  const code = searchParams.get('code');
  const next = safeNextPath(searchParams.get('next'));
  const supabase = await createClient();

  if (tokenHash && type) {
    const { data, error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (error) redirect(`/${locale}/auth-error?reason=${authErrorReason(error.code)}`);
    // Password recovery goes straight to choosing the new password.
    if (type === 'recovery') redirect(next);
    redirect(await destination(data.user, next));
  }

  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    // Supabase only issues the code after verifying the email, so the address is already
    // confirmed; the exchange fails when the link is opened in another browser or device.
    if (error) redirect(`/${locale}/login?confirmed=1`);
    redirect(await destination(data.user, next));
  }

  redirect(`/${locale}/auth-error?reason=missing_token`);
}

// Stripe customer + onboarding when incomplete (lib/server/onboarding.ts).
async function destination(user: User | null, next: string): Promise<string> {
  if (!user) return next;
  return postSignInDestination({ id: user.id, email: user.email }, next);
}
