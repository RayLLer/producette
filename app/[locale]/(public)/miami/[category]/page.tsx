import type { Metadata } from 'next';
import { cache } from 'react';
import { notFound, permanentRedirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { alternatesForPaths } from '@/lib/seo';
import { getCategoryPage } from '@/lib/server/explore';
import { exploreQuery, parseExploreParams } from '@/lib/domain/explore';
import type { Locale } from '@/lib/domain/public-listing';
import { calendarDateIn } from '@/lib/domain/time-zone';
import { ExploreView } from '@/components/explore/explore-view';

// Category page (N5, part 2c; docs/explorar.md → Categorías): Explore filtered by one active type,
// at a readable URL per language (/es/miami/<slug_es>, /en/miami/<slug_en>), with the title and
// intro the admin edits in the catalog. Public, no session.

type Props = {
  params: Promise<{ locale: string; category: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const categoryFor = cache((slug: string, locale: Locale) => getCategoryPage(slug, locale));

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { locale, category } = await params;
  const page = await categoryFor(category, locale as Locale);
  if (!page) return {};
  const t = await getTranslations({ locale, namespace: 'Explore.category' });
  const title = page.title ?? t('title', { type: page.name });
  const filtered = Object.keys(await searchParams).length > 0;
  return {
    title,
    description: page.intro ?? t('intro', { type: page.name }),
    alternates: alternatesForPaths({ es: `/miami/${page.slugs.es}`, en: `/miami/${page.slugs.en}` }, locale as Locale),
    robots: filtered ? { index: false, follow: true } : undefined,
  };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { locale, category } = await params;
  setRequestLocale(locale);
  const page = await categoryFor(category, locale as Locale);
  if (!page) notFound();

  const raw = await searchParams;
  const filters = { ...parseExploreParams(raw, calendarDateIn(new Date())), type: page.key };
  // The other language's slug (language switcher, shared links) moves for good to this one.
  const slug = page.slugs[locale as Locale];
  if (category !== slug) permanentRedirect(`/${locale}/miami/${slug}${exploreQuery({ ...filters, type: null })}`);

  const t = await getTranslations('Explore');
  return (
    <ExploreView
      filters={filters}
      heading={
        <header>
          <nav aria-label={t('category.breadcrumbLabel')} className="text-sm text-muted-foreground">
            <Link href="/explore" className="underline-offset-4 hover:underline">
              {t('title')}
            </Link>
            <span aria-hidden="true"> / </span>
            <Link href={`/explore?kind=${page.kind}`} className="underline-offset-4 hover:underline">
              {t(page.kind === 'location' ? 'tabs.location' : 'tabs.service')}
            </Link>
          </nav>
          <h1 className="mt-2 text-3xl font-bold tracking-tight tablet:text-4xl">{page.title ?? t('category.title', { type: page.name })}</h1>
          <p className="mt-2 max-w-3xl text-muted-foreground">{page.intro ?? t('category.intro', { type: page.name })}</p>
        </header>
      }
    />
  );
}
