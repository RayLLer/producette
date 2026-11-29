import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { getMyAccount } from '@/lib/server/profile';
import { ProfileForm } from './profile-form';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ saved?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Account.meta' });
  return { title: t('profile'), robots: { index: false, follow: false } };
}

// "Mi perfil" of the Client (alcance 51, 61). Photo and area arrive with their stages; the
// public preview ("así te ven los Hosts") arrives with requests in N6.
export default async function ProfilePage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const viewer = await requireOnboardedUser();
  const account = await getMyAccount(viewer);
  const t = await getTranslations('Account.profile');
  const justSaved = (await searchParams).saved === '1';

  return (
    <div className="grid gap-8">
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('description')}</p>
      </header>

      <ProfileForm
        initial={{ displayName: account.displayName ?? '', bio: account.bio ?? '', locale: account.locale }}
        justSaved={justSaved}
      />

      <section className="rounded-lg border bg-card p-5">
        <h2 className="font-semibold">{t('privacy.title')}</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{t('privacy.body')}</p>
      </section>
    </div>
  );
}
