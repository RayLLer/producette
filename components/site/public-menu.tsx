'use client';

import NextLink from 'next/link';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

// "Menú" for visitors without a session below 900 px (prototype): public links, plus log in
// and sign up below 600 px, where they leave the bar.
export function PublicMenu({ links }: { links: { href: string; label: string }[] }) {
  const t = useTranslations('Nav');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="inline-flex h-11 items-center rounded-md border bg-card px-4 text-sm font-medium desktop:hidden">
        {t('menu')}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        {links.map((l) => (
          <DropdownMenuItem key={l.href} asChild className="min-h-11">
            <Link href={l.href}>{l.label}</Link>
          </DropdownMenuItem>
        ))}
        <div className="tablet:hidden">
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild className="min-h-11">
            <NextLink href="/auth/login">{t('login')}</NextLink>
          </DropdownMenuItem>
          <DropdownMenuItem asChild className="min-h-11">
            <NextLink href="/auth/sign-up">{t('signUp')}</NextLink>
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
