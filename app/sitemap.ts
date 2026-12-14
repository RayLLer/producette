import type { MetadataRoute } from 'next';
import { appEnv } from '@/lib/app-env';
import { routing } from '@/i18n/routing';
import { listSitemapListings } from '@/lib/server/public-listings';
import { listSitemapCategories } from '@/lib/server/explore';

// Listings come from the database: regenerate at most every hour instead of only at build time.
export const revalidate = 3600;

const BASE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

type Locale = (typeof routing.locales)[number];
type Frequency = NonNullable<MetadataRoute.Sitemap[number]['changeFrequency']>;

/** One entry per language; `paths` differ by language when the page has a readable slug. */
function localizedEntries(
  paths: string | Record<Locale, string>,
  priority: number,
  changeFrequency: Frequency,
  lastModified: Date = new Date(),
): MetadataRoute.Sitemap {
  const pathFor = (l: Locale) => {
    const p = typeof paths === 'string' ? paths : paths[l];
    return p === '/' ? '' : p;
  };
  return routing.locales.map((locale: Locale) => ({
    url: `${BASE}/${locale}${pathFor(locale)}`,
    lastModified,
    changeFrequency,
    priority,
    alternates: {
      languages: Object.fromEntries(routing.locales.map((l: Locale) => [l, `${BASE}/${l}${pathFor(l)}`])),
    },
  }));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (appEnv !== 'production') return [];

  const [listings, categories] = await Promise.all([listSitemapListings(), listSitemapCategories()]);
  return [
    ...localizedEntries('/', 1.0, 'weekly'),
    ...localizedEntries('/explore', 0.9, 'daily'),
    ...categories.flatMap((c) => localizedEntries({ es: `/miami/${c.es}`, en: `/miami/${c.en}` }, 0.8, 'daily')),
    ...localizedEntries('/how-it-works', 0.8, 'monthly'),
    ...localizedEntries('/pricing', 0.8, 'monthly'),
    ...localizedEntries('/become-a-host', 0.8, 'monthly'),
    ...listings.flatMap((l) =>
      localizedEntries({ es: `/listings/${l.segments.es}`, en: `/listings/${l.segments.en}` }, 0.7, 'weekly', new Date(l.updatedAt)),
    ),
  ];
}
