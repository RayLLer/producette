import { Suspense } from 'react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { getViewer } from '@/lib/server/auth';
import { getHeaderAccount } from '@/lib/server/site';
import { AccountMenu } from './account-menu';
import { NotificationBell } from './notification-bell';
import { LocaleSwitcher } from './locale-switcher';
import { ModeSwitch } from './mode-switch';
import { PublicMenu } from './public-menu';
import { PUBLIC_LINKS } from './links';

// Top bar (prototype navbar; alcance 57 and 415). Public links stay in the bar from 900 px;
// below that they move into the menu. The account part depends on the session.
export async function SiteHeader() {
  const t = await getTranslations('Nav');
  const viewer = await getViewer();
  const account = viewer ? await getHeaderAccount(viewer) : null;
  const links = PUBLIC_LINKS.map((l) => ({ href: l.href, label: t(l.key) }));

  return (
    <header
      className="sticky z-40 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80"
      style={{ top: 'env(safe-area-inset-top, 0px)' }}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 tablet:px-6">
        <Link href="/" className="flex items-center gap-2 text-lg font-bold" aria-label={t('home')}>
          <span aria-hidden="true" className="size-3 rounded-sm bg-primary" />
          Producette
        </Link>

        <nav className="hidden desktop:flex desktop:items-center desktop:gap-1" aria-label={t('menu')}>
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground"
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <Suspense fallback={null}>
            <LocaleSwitcher />
          </Suspense>
          {account ? (
            <>
              <ModeSwitch
                active={account.activeMode}
                hasHostProfile={account.hasHostProfile}
                labels={{ group: t('modeSwitch'), client: t('client'), host: t('host') }}
              />
              <NotificationBell viewer={viewer!} />
              <AccountMenu account={account} links={links} />
            </>
          ) : (
            <>
              <Link href="/login" className="hidden px-2 py-2 text-sm font-medium tablet:inline">
                {t('login')}
              </Link>
              <Link
                href="/sign-up"
                className="hidden h-10 items-center rounded-md bg-secondary px-4 text-sm font-medium text-secondary-foreground tablet:inline-flex"
              >
                {t('signUp')}
              </Link>
              <PublicMenu links={links} />
            </>
          )}
        </div>
      </div>
    </header>
  );
}
