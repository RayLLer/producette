import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { Geist } from 'next/font/google';
import { NextIntlClientProvider } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { ForbiddenError, requireRole, type PanelViewer } from '@/lib/server/auth';
import { EnvBanner } from '@/components/env-banner';
import { AdminNav } from './admin-nav';

const geistSans = Geist({ variable: '--font-geist-sans', display: 'swap', subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Panel · Producette',
  robots: { index: false, follow: false },
};

// Admin panel: Spanish only, no language in the URL (CLAUDE.md). The proxy sends visitors
// without a session to the login; here only active panel users get in. Every Server Action
// checks requireRole() again for its own roles.
export default async function AdminLayout({ children }: { children: ReactNode }) {
  setRequestLocale('es');
  const t = await getTranslations('Admin');
  let viewer: PanelViewer | null = null;
  try {
    viewer = await requireRole(['admin', 'soporte', 'finanzas']);
  } catch (err) {
    if (!(err instanceof ForbiddenError)) throw err;
  }

  return (
    <html lang="es" className={geistSans.variable}>
      <body className="antialiased">
        <NextIntlClientProvider locale="es">
          {viewer ? (
            <div className="min-h-dvh bg-background">
              <header className="border-b bg-card">
                <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 tablet:px-6">
                  <Link href="/admin" className="font-bold">
                    {t('brand')}
                  </Link>
                  <AdminNav role={viewer.role} />
                  <span className="ml-auto text-xs font-medium text-muted-foreground">{t(`roles.${viewer.role}`)}</span>
                </div>
              </header>
              <main className="mx-auto max-w-6xl px-4 py-8 tablet:px-6">{children}</main>
            </div>
          ) : (
            <main className="mx-auto grid max-w-lg gap-3 px-4 py-16">
              <h1 className="text-2xl font-bold">{t('forbidden.title')}</h1>
              <p className="text-muted-foreground">{t('forbidden.body')}</p>
              <Link href="/es" className="underline underline-offset-4">
                {t('forbidden.back')}
              </Link>
            </main>
          )}
        </NextIntlClientProvider>
        <EnvBanner />
      </body>
    </html>
  );
}
