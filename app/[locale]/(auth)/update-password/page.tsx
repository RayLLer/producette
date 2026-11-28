import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getViewer } from '@/lib/server/auth';
import { AuthCard } from '@/components/auth/auth-card';
import { UpdatePasswordForm } from '@/components/auth/update-password-form';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Auth.meta' });
  return { title: t('update'), robots: { index: false, follow: false } };
}

// Reached from the recovery email: /auth/confirm opens the session first.
export default async function UpdatePasswordPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  if (!(await getViewer())) redirect(`/${locale}/forgot-password`);
  const t = await getTranslations('Auth');

  return (
    <AuthCard title={t('update.title')} description={t('update.description')}>
      <UpdatePasswordForm />
    </AuthCard>
  );
}
