import 'server-only';
import { cookies, headers } from 'next/headers';
import { localeFrom } from '@/lib/domain/auth-errors';

/**
 * Language for redirects from places without a locale in the URL (route handlers under
 * /auth, requireUser): the site's NEXT_LOCALE cookie, then the browser language, then Spanish.
 */
export async function requestLocale(): Promise<'es' | 'en'> {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  return localeFrom(cookieStore.get('NEXT_LOCALE')?.value, headerList.get('accept-language'));
}
