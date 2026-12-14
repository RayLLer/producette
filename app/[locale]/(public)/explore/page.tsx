import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { alternatesFor } from '@/lib/seo';
import { parseExploreParams } from '@/lib/domain/explore';
import { calendarDateIn } from '@/lib/domain/time-zone';
import { ExploreView } from '@/components/explore/explore-view';

// Explore (N5, part 2b). Public, no session. A filtered search points its canonical to /explore:
// the pages meant for Google are this one and the category pages (part 2c).
type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Explore.meta' });
  const filtered = Object.keys(await searchParams).length > 0;
  return {
    title: t('title'),
    description: t('description'),
    alternates: alternatesFor('/explore', locale as 'es' | 'en'),
    // Endless filter combinations would only dilute the index.
    robots: filtered ? { index: false, follow: true } : undefined,
  };
}

export default async function ExplorePage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Explore');
  const filters = parseExploreParams(await searchParams, calendarDateIn(new Date()));
  return (
    <ExploreView
      filters={filters}
      basePath="/explore"
      heading={<h1 className="text-3xl font-bold tracking-tight tablet:text-4xl">{t('title')}</h1>}
    />
  );
}
