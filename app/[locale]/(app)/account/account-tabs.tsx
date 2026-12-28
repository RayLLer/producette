'use client';

import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { cn } from '@/lib/utils';

const TABS = [
  { href: '/account', key: 'home' },
  { href: '/account/requests', key: 'requests' },
  { href: '/account/quotes', key: 'quotes' },
  { href: '/account/messages', key: 'messages' },
  { href: '/account/profile', key: 'profile' },
  { href: '/account/verification', key: 'verification' },
] as const;

// Side tabs from 900 px; a row that scrolls inside its own box below that (prototype).
export function AccountTabs() {
  const t = useTranslations('Account.tabs');
  const pathname = usePathname();

  return (
    <nav aria-label={t('label')} className="-mx-4 overflow-x-auto px-4 desktop:mx-0 desktop:px-0">
      <ul className="flex gap-1 desktop:flex-col">
        {TABS.map((tab) => {
          const active = tab.href === '/account' ? pathname === tab.href : pathname.startsWith(tab.href);
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-4 text-sm font-medium desktop:w-full',
                  active ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t(tab.key)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
