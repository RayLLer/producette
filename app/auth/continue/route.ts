import { redirect } from 'next/navigation';
import { type NextRequest } from 'next/server';
import { getViewer } from '@/lib/server/auth';
import { postSignInDestination } from '@/lib/server/onboarding';
import { safeNextPath } from '@/lib/domain/safe-redirect';

// After a password login: same final step as email confirmation and Google
// (Stripe customer + onboarding when incomplete), decided on the server.
export async function GET(request: NextRequest) {
  const next = safeNextPath(request.nextUrl.searchParams.get('next'));
  const viewer = await getViewer();
  if (!viewer) redirect(`/auth/login?next=${encodeURIComponent(next)}`);
  redirect(await postSignInDestination(viewer, next));
}
