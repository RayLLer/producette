import type { ReactNode } from 'react';
import { setRequestLocale } from 'next-intl/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { AccountTabs } from './account-tabs';

// Client account (Modo Cliente). Every page needs a fully onboarded user. Sections join the
// tabs as their stages arrive (reservations, quotes, messages, payments).
export default async function AccountLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireOnboardedUser();

  return (
    <div className="mx-auto grid max-w-6xl gap-6 px-4 py-8 tablet:px-6 desktop:grid-cols-[200px_1fr] desktop:py-12">
      <AccountTabs />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
