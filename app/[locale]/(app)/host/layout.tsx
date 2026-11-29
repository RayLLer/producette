import type { ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { getHostState } from '@/lib/server/host';

// Modo Host. Every page needs an onboarded user with a Host profile; without one, the page
// that explains how to become a Host. Sections join as their stages arrive (alcance 415).
export default async function HostLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const viewer = await requireOnboardedUser();
  const host = await getHostState(viewer.id);
  if (!host.hasHostProfile) redirect(`/${locale}/become-a-host`);

  return <div className="mx-auto max-w-4xl px-4 py-8 tablet:px-6 desktop:py-12">{children}</div>;
}
