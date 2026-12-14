import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { getMyHostProfile } from '@/lib/server/host-profile';
import { getIdentityState } from '@/lib/server/identity';
import { IdentityBadge } from '@/components/site/identity-badge';
import { HostBioForm } from './host-bio-form';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'HostMyProfile' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// "Mi perfil" in Modo Host (alcance 416; prototype "Mi perfil" of the Host). The Host edits their
// presentation; the name is the account's. The layout already requires a Host profile.
export default async function HostProfilePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const viewer = await requireOnboardedUser();
  const [profile, identity, t] = await Promise.all([getMyHostProfile(viewer), getIdentityState(viewer.id), getTranslations('HostMyProfile')]);
  if (!profile) notFound();

  return (
    <div className="grid gap-8">
      <header className="grid gap-3">
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
        <div className="flex flex-wrap items-center gap-3">
          <IdentityBadge verified={identity.verified} />
          {identity.verified ? (
            <Link href={`/hosts/${profile.profileId}`} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">
              {t('preview')}
            </Link>
          ) : (
            <p className="text-sm text-muted-foreground">{t('previewNeedsIdentity')}</p>
          )}
        </div>
      </header>

      <section className="grid gap-4 rounded-lg border bg-card p-5">
        <h2 className="font-semibold">{t('info')}</h2>
        <div className="grid gap-1">
          <p className="text-sm font-medium">{t('publicName')}</p>
          <p className="text-lg font-semibold">{profile.publicName ?? t('noName')}</p>
          <p className="text-sm text-muted-foreground">
            {t.rich('nameHint', { link: (chunks) => <Link href="/account/profile" className="underline underline-offset-4">{chunks}</Link> })}
          </p>
        </div>
        <HostBioForm initialBio={profile.bio ?? ''} />
      </section>

      <section className="rounded-lg border bg-card p-5">
        <h2 className="font-semibold">{t('whatClientsSee.title')}</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{t('whatClientsSee.body')}</p>
      </section>
    </div>
  );
}
