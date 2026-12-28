'use client';

import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { switchMode } from '@/app/[locale]/mode-actions';
import type { HeaderAccount } from '@/lib/server/site';

// Avatar menu. Account pages of each mode (alcance 415) join as they are built: "Mi cuenta"
// and "Mi perfil" in N1, "Panel del Host" in N2, and so on. Below 900 px it also carries the
// public links, and below 600 px the mode switch.
export function AccountMenu({
  account,
  links,
}: {
  account: HeaderAccount;
  links: { href: string; label: string }[];
}) {
  const t = useTranslations('Nav');
  const locale = useLocale();
  const router = useRouter();
  const inHostMode = account.activeMode === 'host';

  async function logout() {
    // Only this browser: logging out on the phone must not log out the laptop.
    await createClient().auth.signOut({ scope: 'local' });
    router.push(`/${locale}`);
    router.refresh();
  }

  function changeMode(mode: 'client' | 'host') {
    const data = new FormData();
    data.set('mode', mode);
    void switchMode(data);
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t('accountMenu')}
        className="grid size-11 place-items-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="grid size-9 place-items-center rounded-full bg-secondary text-xs font-bold text-secondary-foreground">
          {account.initials}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="truncate">{account.displayName ?? t('accountMenu')}</span>
          <span className="text-xs font-normal text-muted-foreground">
            {inHostMode ? t('hostMode') : t('clientMode')}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />

        {!inHostMode && (
          <>
            <DropdownMenuItem asChild className="min-h-11">
              <Link href="/account">{t('myAccount')}</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-11">
              <Link href="/account/requests">{t('myRequests')}</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-11">
              <Link href="/account/quotes">{t('myQuotes')}</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-11">
              <Link href="/account/messages">{t('messages')}</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-11">
              <Link href="/account/profile">{t('myProfile')}</Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}

        {inHostMode && (
          <>
            <DropdownMenuItem asChild className="min-h-11">
              <Link href="/host">{t('hostPanel')}</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-11">
              <Link href="/host/requests">{t('hostRequests')}</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-11">
              <Link href="/host/quotes">{t('hostQuotes')}</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-11">
              <Link href="/host/messages">{t('messages')}</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-11">
              <Link href="/host/listings">{t('myListings')}</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-11">
              <Link href="/host/calendar">{t('calendar')}</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="min-h-11">
              <Link href="/host/profile">{t('myProfile')}</Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}

        {inHostMode ? (
          <DropdownMenuItem className="min-h-11" onSelect={() => changeMode('client')}>
            {t('switchToClient')}
          </DropdownMenuItem>
        ) : account.hasHostProfile ? (
          <DropdownMenuItem className="min-h-11" onSelect={() => changeMode('host')}>
            {t('switchToHost')}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem asChild className="min-h-11">
            <Link href="/become-a-host">{t('activateHost')}</Link>
          </DropdownMenuItem>
        )}

        <div className="desktop:hidden">
          <DropdownMenuSeparator />
          {links.map((l) => (
            <DropdownMenuItem key={l.href} asChild className="min-h-11">
              <Link href={l.href}>{l.label}</Link>
            </DropdownMenuItem>
          ))}
        </div>

        <DropdownMenuSeparator />
        <DropdownMenuItem className="min-h-11" onSelect={logout}>
          {t('logout')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
