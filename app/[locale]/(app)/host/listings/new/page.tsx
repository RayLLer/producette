import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { getListingFormCatalog } from '@/lib/server/listings';
import { NewListingForm } from './new-listing-form';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ kind?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'HostListings.meta' });
  return { title: t('new'), robots: { index: false, follow: false } };
}

export default async function NewListingPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { kind } = await searchParams;
  await requireOnboardedUser();
  const [t, catalog] = await Promise.all([getTranslations('HostListings'), getListingFormCatalog()]);
  const types = catalog.types.map((x) => ({
    key: x.key,
    kind: x.kind as 'location' | 'service',
    name: locale === 'en' ? x.nameEn : x.nameEs,
  }));

  return (
    <div className="grid max-w-2xl gap-6">
      <Link href="/host/listings" className="text-sm underline-offset-4 hover:underline">
        {t('back')}
      </Link>
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('new.title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('new.intro')}</p>
      </header>
      <NewListingForm
        types={types}
        defaultKind={kind === 'service' ? 'service' : 'location'}
        defaultLocale={locale === 'en' ? 'en' : 'es'}
      />
    </div>
  );
}
