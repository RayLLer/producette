import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AuthCard } from '@/components/auth/auth-card';
import { ResendConfirmation } from '@/components/auth/resend-confirmation';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Auth.meta' });
  return { title: t('signUpSuccess'), robots: { index: false, follow: false } };
}

export default async function SignUpSuccessPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Auth');

  return (
    <AuthCard title={t('signUpSuccess.title')} description={t('signUpSuccess.description')}>
      <p className="text-sm text-muted-foreground">{t('signUpSuccess.body')}</p>
      <ResendConfirmation />
    </AuthCard>
  );
}
