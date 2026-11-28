import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getViewer } from '@/lib/server/auth';
import { AuthCard } from '@/components/auth/auth-card';
import { SignUpForm } from '@/components/auth/sign-up-form';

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

  return (
    <AuthCard title={t('signUp.title')} description={t('signUp.description')}>
      <SignUpForm />
    </AuthCard>
  );
}
