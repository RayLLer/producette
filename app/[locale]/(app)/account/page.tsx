import type { Metadata } from 'next';
import { getFormatter, getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { getMyAccount } from '@/lib/server/profile';
import { getIdentityState } from '@/lib/server/identity';
import { IdentityBadge } from '@/components/site/identity-badge';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Account.meta' });
  return { title: t('home'), robots: { index: false, follow: false } };
}

// "Mi cuenta" home (prototype acctResumen). Reservations, payments and reviews join in later
// stages; identity verification turns into a real status in N2.
export default async function AccountHomePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const viewer = await requireOnboardedUser();
  const [account, identity] = await Promise.all([getMyAccount(viewer), getIdentityState(viewer.id)]);
  const t = await getTranslations('Account.home');
  const format = await getFormatter();
  const firstName = (account.displayName ?? '').split(' ')[0] || '';
  const memberSince = format.dateTime(new Date(account.memberSince), { month: 'long', year: 'numeric' });

  return (
    <div className="grid gap-8">
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('hello', { name: firstName })}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('memberSince', { date: memberSince })}</p>
      </header>

      <section>
        <h2 className="text-lg font-semibold">{t('nextTitle')}</h2>
        <ul className="mt-3 grid gap-3">
          {!account.bio && (
            <li className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{t('completeProfile.title')}</p>
                <p className="text-sm text-muted-foreground">{t('completeProfile.body')}</p>
              </div>
              <Link
                href="/account/profile"
                className="inline-flex h-11 items-center rounded-md bg-secondary px-4 text-sm font-medium text-secondary-foreground"
              >
                {t('completeProfile.cta')}
              </Link>
            </li>
          )}
          {identity.verified ? (
            <li className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
              <IdentityBadge verified />
              <p className="text-sm text-muted-foreground">{t('identity.verified')}</p>
            </li>
          ) : (
            <li className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{t('identity.title')}</p>
                <p className="text-sm text-muted-foreground">{t('identity.body')}</p>
              </div>
              <Link
                href="/account/verification"
                className="inline-flex h-11 items-center rounded-md bg-secondary px-4 text-sm font-medium text-secondary-foreground"
              >
                {t('identity.cta')}
              </Link>
            </li>
          )}
          <li className="rounded-lg border bg-card p-4">
            <p className="font-medium">{t('payment.title')}</p>
            <p className="text-sm text-muted-foreground">{t('payment.body')}</p>
          </li>
        </ul>
      </section>

      <section className="rounded-lg border bg-card p-5">
        <h2 className="font-semibold">{t('modes.title')}</h2>
        <dl className="mt-3 grid gap-1 text-sm">
          <div className="flex justify-between">
            <dt>{t('modes.client')}</dt>
            <dd className="text-muted-foreground">{t('modes.active')}</dd>
          </div>
          <div className="flex justify-between">
            <dt>{t('modes.host')}</dt>
            <dd className="text-muted-foreground">{account.hasHostProfile ? t('modes.active') : t('modes.inactive')}</dd>
          </div>
        </dl>
        <p className="mt-3 text-xs text-muted-foreground">{t('modes.body')}</p>
        {!account.hasHostProfile && (
          <Link href="/become-a-host" className="mt-3 inline-flex h-11 items-center rounded-md border px-4 text-sm font-medium">
            {t('modes.activate')}
          </Link>
        )}
      </section>
    </div>
  );
}
