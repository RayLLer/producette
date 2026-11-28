import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { alternatesFor } from '@/lib/seo';
import { feePercents, foundersLeft } from '@/lib/domain/account-display';
import { countFounders, getCurrentFeeSettings } from '@/lib/server/site';
import { FaqList, PageIntro } from '@/components/site/content';
import { ProtectedFeeCalculator } from '@/components/site/fee-calculators';

type Params = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Pricing.meta' });
  return { title: t('title'), description: t('description'), alternates: alternatesFor('/pricing', locale as 'es' | 'en') };
}

const CLIENT_FEATURES = ['f1', 'f2', 'f3', 'f4', 'f5'] as const;
const HOST_FEATURES = ['f1', 'f2', 'f3', 'f4'] as const;
const FAQ = ['membership', 'referral', 'when', 'receipt'] as const;

function Check() {
  return (
    <span aria-hidden="true" className="mt-0.5 text-foreground">
      ✓
    </span>
  );
}

export default async function PricingPage({ params }: Params) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Pricing');
  const settings = await getCurrentFeeSettings();
  const rates = feePercents(settings);
  const left = foundersLeft(await countFounders());

  return (
    <main className="mx-auto max-w-6xl px-4 py-10 tablet:px-6 desktop:py-16">
      <PageIntro eyebrow={t('eyebrow')} title={t('title')}>
        <p>{t('intro', rates)}</p>
        <p className="mt-2 text-sm">{t('noMembership')}</p>
      </PageIntro>

      <div className="mt-10 grid gap-6 desktop:grid-cols-2">
        <section className="rounded-lg border bg-card p-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('client.badge')}</p>
          <h2 className="mt-2 text-xl font-bold">{t('client.title')}</h2>
          <p className="mt-2">
            <span className="text-4xl font-bold">{t('client.price')}</span>{' '}
            <span className="text-muted-foreground">/ {t('client.per')}</span>
          </p>
          <p className="mt-2 text-sm text-muted-foreground">{t('client.fee', rates)}</p>
          <ul className="mt-4 grid gap-2 text-sm">
            {CLIENT_FEATURES.map((f) => (
              <li key={f} className="flex gap-2">
                <Check />
                {t(`client.${f}`)}
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-lg border-2 border-foreground bg-card p-6">
          <h2 className="text-xl font-bold">{t('host.title')}</h2>
          <p className="mt-2">
            <span className="text-4xl font-bold">{t('host.price', rates)}</span>{' '}
            <span className="text-muted-foreground">{t('host.per')}</span>
          </p>
          <ul className="mt-2 grid gap-1 text-sm text-muted-foreground">
            <li>{t('host.founder', rates)}</li>
            <li>{t('host.referral', rates)}</li>
          </ul>
          <ul className="mt-4 grid gap-2 text-sm">
            {HOST_FEATURES.map((f) => (
              <li key={f} className="flex gap-2">
                <Check />
                {t(`host.${f}`)}
              </li>
            ))}
          </ul>
          <Link
            href="/become-a-host"
            className="mt-6 inline-flex h-11 items-center rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground"
          >
            {t('host.cta')}
          </Link>
        </section>
      </div>

      <div className="mt-6 grid gap-6 desktop:grid-cols-2">
        <ProtectedFeeCalculator settings={settings} clientFee={rates.clientFee} />
        <section id="founders" className="scroll-mt-24 rounded-lg bg-secondary p-6 text-secondary-foreground">
          <h2 className="text-xl font-bold">
            <span aria-hidden="true" className="text-rating">
              ★{' '}
            </span>
            {t('founders.title')}
          </h2>
          <p className="mt-2 text-sm leading-6 text-white/80">{t('founders.body', rates)}</p>
          <p className="mt-4 text-lg font-semibold">{t('founders.left', { left })}</p>
        </section>
      </div>

      <FaqList
        title={t('faqTitle')}
        items={FAQ.map((key) => ({ q: t(`faq.${key}.q`), a: t(`faq.${key}.a`, rates) }))}
      />
    </main>
  );
}
