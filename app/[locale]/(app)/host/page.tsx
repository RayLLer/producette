import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CheckCircle2, Circle, Clock } from 'lucide-react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { getIdentityState } from '@/lib/server/identity';
import { getHostState } from '@/lib/server/host';
import { SetUpPayoutsButton } from './payouts-button';
import { CopyLink } from './copy-link';
import { getMyReferralLink } from '@/lib/server/referral';
import { hasPublishedListing } from '@/lib/server/listings';
import { getCurrentFeeSettings } from '@/lib/server/site';
import { feePercents } from '@/lib/domain/account-display';
import { REFERRAL_WINDOW_DAYS } from '@/lib/domain/referral';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ payouts?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'HostPanel.meta' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

const outline =
  'inline-flex h-11 items-center justify-self-start rounded-md border bg-card px-5 text-sm font-medium hover:bg-secondary';
const primary =
  'inline-flex h-11 items-center justify-self-start rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground';

// Host panel (N2): what is missing before taking bookings. Identity, payouts and, from N3,
// listings. Payout status comes from host_stripe_accounts, kept up to date by the v2 webhooks.
// Only one coral button: the first step still to do.
export default async function HostPanelPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { payouts: notice } = await searchParams;
  const viewer = await requireOnboardedUser();
  const [identity, host, t, referralLink, settings, published] = await Promise.all([
    getIdentityState(viewer.id),
    getHostState(viewer.id),
    getTranslations('HostPanel'),
    getMyReferralLink(viewer.id),
    getCurrentFeeSettings(),
    hasPublishedListing(viewer.id),
  ]);
  const rates = feePercents(settings);
  const identityDone = identity.verified;
  const payoutsDone = host.payouts === 'ready';
  const payoutsLink = host.payouts === 'action_needed' ? 'complete' : 'continue';

  return (
    <div className="grid gap-6">
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('intro')}</p>
      </header>

      {notice === 'returned' && !payoutsDone && (
        <p role="status" className="rounded-lg border bg-card p-4 text-sm">
          {t('payouts.returned')}
        </p>
      )}
      {notice === 'error' && (
        <p role="alert" className="rounded-lg border bg-card p-4 text-sm text-destructive">
          {t('payouts.startError')}
        </p>
      )}

      <ol aria-label={t('stepsLabel')} className="grid gap-4">
        <Step done={identityDone} title={t('identity.title')} status={identityDone ? t('done') : t('pending')}>
          <p className="text-sm text-muted-foreground">{identityDone ? t('identity.doneBody') : t('identity.body')}</p>
          {!identityDone && (
            <Link href="/account/verification" className={primary}>
              {t('identity.action')}
            </Link>
          )}
        </Step>

        <Step done={payoutsDone} title={t('payouts.title')} status={payoutsDone ? t('done') : t('pending')}>
          <p className={host.payouts === 'action_needed' ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
            {t(`payouts.${host.payouts}`)}
          </p>
          {host.payouts === 'not_started' &&
            // While identity is pending, its button is the coral one.
            <SetUpPayoutsButton secondary={!identityDone} />}
          {(host.payouts === 'in_progress' || host.payouts === 'action_needed') && (
            <a href={`/${locale}/host/payouts/onboarding`} className={identityDone ? primary : outline}>
              {t(`payouts.${payoutsLink}`)}
            </a>
          )}
          {payoutsDone && (
            <a href={`/${locale}/host/payouts/dashboard`} className={outline}>
              {t('payouts.dashboard')}
            </a>
          )}
        </Step>

        {/* Done once a listing is published (approved by the panel). */}
        <Step done={published} title={t('listings.title')} status={published ? t('done') : t('pending')}>
          <p className="text-sm text-muted-foreground">{t('listings.body')}</p>
          <Link href="/host/listings" className={outline}>
            {t('listings.action')}
          </Link>
        </Step>
      </ol>

      {referralLink && (
        <section aria-labelledby="referral-title" className="grid gap-3 rounded-lg border bg-card p-5">
          <h2 id="referral-title" className="font-semibold">
            {t('referral.title')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t('referral.body', { referralFee: rates.referralFee })}
          </p>
          <CopyLink url={referralLink} />
          <p className="text-xs text-muted-foreground">{t('referral.rules', { days: REFERRAL_WINDOW_DAYS })}</p>
        </section>
      )}
    </div>
  );
}

function Step({
  done,
  soon = false,
  title,
  status,
  children,
}: {
  done: boolean;
  soon?: boolean;
  title: string;
  status: string;
  children: ReactNode;
}) {
  const Icon = done ? CheckCircle2 : soon ? Clock : Circle;
  return (
    <li className="grid gap-3 rounded-lg border bg-card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Icon className={done ? 'size-5 text-protect' : 'size-5 text-muted-foreground'} aria-hidden="true" />
        <h2 className="font-semibold">{title}</h2>
        <span className="ml-auto text-xs font-medium text-muted-foreground">{status}</span>
      </div>
      {children}
    </li>
  );
}
