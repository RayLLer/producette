'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import type { PanelRole } from '@/lib/server/auth';

const LINKS = [
  { href: '/admin', key: 'home' },
  { href: '/admin/review', key: 'review' },
  { href: '/admin/reports', key: 'reports' },
  { href: '/admin/messages', key: 'messages', roles: ['admin', 'soporte'] },
  { href: '/admin/catalog', key: 'catalog' },
] as const;

export function AdminNav({ role }: { role: PanelRole }) {
  const t = useTranslations('Admin.nav');
  const pathname = usePathname();
  return (
    <nav aria-label={t('label')} className="-mx-1 flex gap-1 overflow-x-auto">
      {LINKS.filter((l) => !('roles' in l) || (l.roles as readonly PanelRole[]).includes(role)).map((l) => {
        const active = l.href === '/admin' ? pathname === '/admin' : pathname.startsWith(l.href);
        return (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-3 text-sm font-medium',
              active ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t(l.key)}
          </Link>
        );
      })}
      <Link href="/es" className="inline-flex min-h-11 items-center whitespace-nowrap rounded-md px-3 text-sm text-muted-foreground hover:text-foreground">
        {t('backToSite')}
      </Link>
    </nav>
  );
}
