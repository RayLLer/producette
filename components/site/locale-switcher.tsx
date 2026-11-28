'use client';

import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';

// Switches between /es and /en keeping the page and its query string. It changes the
// interface language only; the language of emails is set in "Mi perfil" (N1, task 3).
export function LocaleSwitcher() {
  const t = useTranslations('Nav');
  const locale = useLocale();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const other = locale === 'es' ? 'en' : 'es';

  return (
    <Link
      href={search ? `${pathname}?${search}` : pathname}
      locale={other}
      lang={other}
      aria-label={`${t('language')}: ${t(`languages.${other}`)}`}
      className="inline-flex h-11 min-w-11 items-center justify-center rounded-md px-2 text-sm font-medium uppercase text-muted-foreground hover:text-foreground"
    >
      {other}
    </Link>
  );
}
