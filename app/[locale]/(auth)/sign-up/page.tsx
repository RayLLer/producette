import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getViewer } from '@/lib/server/auth';
import { AuthCard } from '@/components/auth/auth-card';
import { SignUpForm } from '@/components/auth/sign-up-form';
import { findHostByReferralCode } from '@/lib/server/referral';
import { REFERRAL_COOKIE, encodeReferralCookie, parseReferralCookie } from '@/lib/domain/referral';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Auth.meta' });
  return { title: t('signUp'), robots: { index: false, follow: false } };
}

export default async function SignUpPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  if (await getViewer()) redirect(`/auth/continue?next=${encodeURIComponent(`/${locale}`)}`);
  const t = await getTranslations('Auth');
  // Arrived from a Host's link (/r/<code>): say who invited them and keep the click with the
  // sign-up, in case the confirmation email is opened in another browser.
  const click = parseReferralCookie((await cookies()).get(REFERRAL_COOKIE)?.value);
  const host = click ? await findHostByReferralCode(click.code) : null;

  return (
    <AuthCard
      title={t('signUp.title')}
      description={t('signUp.description')}
      notice={
        host && (
          <p role="status" className="rounded-md bg-secondary px-4 py-3 text-sm font-medium text-secondary-foreground">
            {host.displayName ? t('signUp.invitedBy', { host: host.displayName }) : t('signUp.invited')}
          </p>
        )
      }
    >
      <SignUpForm referral={host && click ? encodeReferralCookie(click) : null} />
    </AuthCard>
  );
}
