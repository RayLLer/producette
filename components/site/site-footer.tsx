import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';

// Footer (prototype). Ayuda joins when its page exists.
export async function SiteFooter() {
  const t = await getTranslations('Footer');
  const columns: { title: string; links: { href: string; label: string }[] }[] = [
    {
      title: t('clients'),
      links: [
        { href: '/explore', label: t('explore') },
        { href: '/how-it-works', label: t('howItWorks') },
        { href: '/how-it-works#protected-payment', label: t('protectedPayment') },
      ],
    },
    {
      title: t('hosts'),
      links: [
        { href: '/become-a-host', label: t('becomeHost') },
        { href: '/pricing', label: t('pricing') },
        { href: '/pricing#founders', label: t('founders') },
      ],
    },
    {
      title: t('company'),
      links: [
        { href: '/legal/terms', label: t('terms') },
        { href: '/legal/privacy', label: t('privacy') },
      ],
    },
  ];

  return (
    <footer className="mt-16 bg-secondary text-secondary-foreground">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 tablet:grid-cols-2 tablet:px-6 desktop:grid-cols-4">
        <div>
          <p className="text-lg font-bold">Producette</p>
          <p className="mt-2 max-w-[34ch] text-sm text-white/70">{t('tagline')}</p>
        </div>
        {columns.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <p className="text-sm font-semibold">{c.title}</p>
            <ul className="mt-3 grid gap-1">
              {c.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="inline-flex min-h-11 items-center text-sm text-white/70 hover:text-white">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-white/10">
        <p className="mx-auto max-w-6xl px-4 py-6 text-xs text-white/60 tablet:px-6">
          {t('legal', { year: new Date().getFullYear() })}
        </p>
      </div>
    </footer>
  );
}
