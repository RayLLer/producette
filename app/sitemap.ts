import type { MetadataRoute } from 'next';
import { appEnv } from '@/lib/app-env';
import { routing } from '@/i18n/routing';
import { listSitemapListings } from '@/lib/server/public-listings';

// Listings come from the database: regenerate at most every hour instead of only at build time.
export const revalidate = 3600;

const BASE = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';

type Locale = (typeof routing.locales)[number];
type Frequency = NonNullable<MetadataRoute.Sitemap[number]['changeFrequency']>;

function localizedEntries(
  path: string,
  priority: number,
  changeFrequency: Frequency,
  lastModified: Date = new Date(),
): MetadataRoute.Sitemap {
  const cleanPath = path === '/' ? '' : path;
  return routing.locales.map((locale: Locale) => ({
    url: `${BASE}/${locale}${cleanPath}`,
    lastModified,
    changeFrequency,
    priority,
    alternates: {
      languages: Object.fromEntries(
        routing.locales.map((l: Locale) => [l, `${BASE}/${l}${cleanPath}`]),
      ),
    },
  }));
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (appEnv !== 'production') return [];

  // Explore and the category pages join with N5 part 2b.
  const listings = await listSitemapListings();
  return [
    ...localizedEntries('/', 1.0, 'weekly'),
    ...localizedEntries('/how-it-works', 0.8, 'monthly'),
    ...localizedEntries('/pricing', 0.8, 'monthly'),
    ...localizedEntries('/become-a-host', 0.8, 'monthly'),
    ...listings.flatMap((l) => localizedEntries(`/listings/${l.id}`, 0.7, 'weekly', new Date(l.updatedAt))),
  ];
}
