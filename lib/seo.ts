import type { Metadata } from 'next';

export function alternatesFor(
  path: string,
  locale: 'es' | 'en',
): Metadata['alternates'] {
  const clean = path === '/' ? '' : path;
  return {
    canonical: `/${locale}${clean}`,
    languages: {
      es: `/es${clean}`,
      en: `/en${clean}`,
      'x-default': `/es${clean}`,
    },
  };
}

/** Like alternatesFor, for pages whose path differs by language (readable slugs). */
export function alternatesForPaths(paths: Record<'es' | 'en', string>, locale: 'es' | 'en'): Metadata['alternates'] {
  return {
    canonical: `/${locale}${paths[locale]}`,
    languages: { es: `/es${paths.es}`, en: `/en${paths.en}`, 'x-default': `/es${paths.es}` },
  };
}
