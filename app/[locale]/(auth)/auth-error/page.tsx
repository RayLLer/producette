import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { parseAuthErrorReason } from '@/lib/domain/auth-errors';
import { AuthCard } from '@/components/auth/auth-card';
import { ResendConfirmation } from '@/components/auth/resend-confirmation';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ reason?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Auth.meta' });
  return { title: t('error'), robots: { index: false, follow: false } };
}

// Problems with a confirmation link or with Google. The reason comes from a closed list:
// nothing from the URL is shown as text.
export default async function AuthErrorPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const reason = parseAuthErrorReason((await searchParams).reason);
  const t = await getTranslations('Auth');

  return (
    <AuthCard title={t('errorTitle')}>
      <p className="text-sm text-muted-foreground">{t(`errors.${reason}`)}</p>
      <Link href="/login" className="text-sm underline underline-offset-4">
        {t('goToLogin')}
      </Link>
      {reason !== 'oauth_failed' && <ResendConfirmation />}
    </AuthCard>
  );
}
