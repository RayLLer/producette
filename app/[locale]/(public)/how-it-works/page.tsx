import NextLink from 'next/link';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { alternatesFor } from '@/lib/seo';
import { cn } from '@/lib/utils';
import { feePercents } from '@/lib/domain/account-display';
import { getCurrentFeeSettings } from '@/lib/server/site';
import { getViewer } from '@/lib/server/auth';
import { FaqList, PageIntro, StepList } from '@/components/site/content';

type Params = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'HowItWorks.meta' });
  return {
    title: t('title'),
    description: t('description'),
    alternates: alternatesFor('/how-it-works', locale as 'es' | 'en'),
  };
}

const STEPS = ['s1', 's2', 's3', 's4', 's5', 's6'] as const;
const FAQ = ['protected', 'cost', 'noShow', 'kyc', 'extras', 'outside'] as const;

export default async function HowItWorksPage({
  params,
  searchParams,
}: Params & { searchParams: Promise<{ for?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const forHost = (await searchParams).for === 'host';
  const t = await getTranslations('HowItWorks');
  const rates = feePercents(await getCurrentFeeSettings());
  const viewer = await getViewer();
  const side = forHost ? 'host' : 'client';

  const tab = (active: boolean) =>
    cn(
      'inline-flex min-h-11 items-center rounded-md px-4 text-sm font-medium',
      active ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:text-foreground',
    );

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 tablet:px-6 desktop:py-16">
      <PageIntro eyebrow={t('eyebrow')} title={t('title')}>
        {t('intro')}
      </PageIntro>

      <nav className="mt-8 inline-flex rounded-lg border bg-card p-1" aria-label={t('eyebrow')}>
        <Link href="/how-it-works" className={tab(!forHost)} aria-current={!forHost ? 'page' : undefined}>
          {t('tabClient')}
        </Link>
        <Link href="/how-it-works?for=host" className={tab(forHost)} aria-current={forHost ? 'page' : undefined}>
          {t('tabHost')}
        </Link>
      </nav>

      <div className="mt-8">
        <StepList
          steps={STEPS.map((s) => ({
            title: t(`${side}.${s}.title`),
            body: t(`${side}.${s}.body`, rates),
          }))}
        />
      </div>

      <div className="mt-8 flex flex-wrap gap-3">
        {forHost ? (
          <>
            <Link
              href="/become-a-host"
              className="inline-flex h-11 items-center rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              {t('ctaHost')}
            </Link>
            <Link href="/pricing" className="inline-flex h-11 items-center rounded-md border bg-card px-5 text-sm font-medium">
              {t('seePricing')}
            </Link>
          </>
        ) : (
          !viewer && (
            <NextLink
              href="/auth/sign-up"
              className="inline-flex h-11 items-center rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground"
            >
              {t('ctaClient')}
            </NextLink>
          )
        )}
      </div>

      <FaqList
        title={t('faqTitle')}
        items={FAQ.map((key) => ({
          id: key === 'protected' ? 'protected-payment' : undefined,
          q: t(`faq.${key}.q`),
          a: t(`faq.${key}.a`, rates),
        }))}
      />
    </main>
  );
}
