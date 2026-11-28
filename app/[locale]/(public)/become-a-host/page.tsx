import NextLink from 'next/link';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { alternatesFor } from '@/lib/seo';
import { feePercents, foundersLeft } from '@/lib/domain/account-display';
import { countFounders, getCurrentFeeSettings } from '@/lib/server/site';
import { getViewer } from '@/lib/server/auth';
import { PageIntro, StepList } from '@/components/site/content';
import { EarningsCalculator } from '@/components/site/fee-calculators';

type Params = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'BecomeHost.meta' });
  return {
    title: t('title'),
    description: t('description'),
    alternates: alternatesFor('/become-a-host', locale as 'es' | 'en'),
  };
}

const WHY = ['share', 'paid', 'link'] as const;
const STEPS = ['s1', 's2', 's3', 's4'] as const;

// "Publica tu espacio" and the target of "Activar Modo Host" (decision of 2026-11-28).
// N2 turns the button into the real Host activation (Stripe Identity + Connect).
export default async function BecomeHostPage({ params }: Params) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('BecomeHost');
  const settings = await getCurrentFeeSettings();
  const rates = feePercents(settings);
  const left = foundersLeft(await countFounders());
  const viewer = await getViewer();

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 tablet:px-6 desktop:py-16">
      {left > 0 && (
        <p className="mb-4 inline-flex rounded-full bg-secondary px-3 py-1 text-xs font-semibold text-secondary-foreground">
          <span aria-hidden="true" className="mr-1 text-rating">
            ★
          </span>
          {t('badge', { left })}
        </p>
      )}
      <PageIntro title={t('title')}>{t('intro', rates)}</PageIntro>

      <div className="mt-8 flex flex-wrap items-center gap-3">
        {viewer ? (
          <>
            <button
              type="button"
              disabled
              aria-describedby="activate-soon"
              className="inline-flex h-11 items-center rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground opacity-60"
            >
              {t('activate')}
            </button>
            <p id="activate-soon" className="w-full text-sm text-muted-foreground tablet:w-auto">
              {t('activateSoon')}
            </p>
          </>
        ) : (
          <NextLink
            href="/auth/sign-up"
            className="inline-flex h-11 items-center rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground"
          >
            {t('signUpToPublish')}
          </NextLink>
        )}
        <Link href="/pricing" className="inline-flex h-11 items-center rounded-md border bg-card px-5 text-sm font-medium">
          {t('seePricing')}
        </Link>
      </div>

      <div className="mt-12 grid gap-6 desktop:grid-cols-2">
        <EarningsCalculator settings={settings} founderFee={rates.founderFee} />
        <section>
          <h2 className="text-2xl font-bold">{t('whyTitle')}</h2>
          <ul className="mt-4 grid gap-4">
            {WHY.map((w) => (
              <li key={w} className="rounded-lg border bg-card p-5">
                <h3 className="font-semibold">{t(`why.${w}.title`, rates)}</h3>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{t(`why.${w}.body`, rates)}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="mt-12">
        <h2 className="mb-4 text-2xl font-bold">{t('stepsTitle')}</h2>
        <StepList steps={STEPS.map((s) => ({ title: t(`steps.${s}.title`), body: t(`steps.${s}.body`) }))} />
      </section>
    </main>
  );
}
