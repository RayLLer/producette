import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { getViewer } from '@/lib/server/auth';
import { safeNextPath } from '@/lib/domain/safe-redirect';
import { AuthCard } from '@/components/auth/auth-card';
import { LoginForm } from '@/components/auth/login-form';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ next?: string; confirmed?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Auth.meta' });
  return { title: t('login'), robots: { index: false, follow: false } };
}

export default async function LoginPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { next, confirmed } = await searchParams;
  if (await getViewer()) {
    redirect(`/auth/continue?next=${encodeURIComponent(safeNextPath(next ?? `/${locale}`))}`);
  }
  const t = await getTranslations('Auth');

  return (
    <AuthCard
      title={t('login.title')}
      description={t('login.description')}
      notice={
        confirmed === '1' && (
          <p role="status" className="rounded-lg border bg-card p-3 text-sm text-card-foreground">
            {t('confirmedNotice')}
          </p>
        )
      }
    >
      <LoginForm />
    </AuthCard>
  );
}
