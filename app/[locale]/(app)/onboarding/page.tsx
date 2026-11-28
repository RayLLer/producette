import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getViewer } from '@/lib/server/auth';
import { getOnboardingState } from '@/lib/server/onboarding';
import { LEGAL_VERSIONS } from '@/lib/domain/onboarding';
import { safeNextPath } from '@/lib/domain/safe-redirect';
import { OnboardingForm } from './onboarding-form';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Onboarding.meta' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

export default async function OnboardingPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ next?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const next = safeNextPath((await searchParams).next ?? `/${locale}`);

  const viewer = await getViewer();
  if (!viewer) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/onboarding`)}`);

  const state = await getOnboardingState(viewer.id);
  if (state.complete) redirect(next);

  const t = await getTranslations('Onboarding');
  // Someone who accepted an older version and already has a name only needs to re-accept.
  const isUpdate = state.displayName !== null && state.missing.length < 3;

  return (
    <main className="flex min-h-svh w-full items-start justify-center px-4 py-10 tablet:items-center tablet:px-6">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-2xl">{t('title')}</CardTitle>
          <CardDescription>{t(isUpdate ? 'updatedIntro' : 'intro')}</CardDescription>
        </CardHeader>
        <CardContent>
          <OnboardingForm defaultName={state.displayName ?? ''} next={next} versions={{ ...LEGAL_VERSIONS }} />
        </CardContent>
      </Card>
    </main>
  );
}
