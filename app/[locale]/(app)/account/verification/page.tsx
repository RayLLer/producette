import type { Metadata } from 'next';
import { getFormatter, getTranslations, setRequestLocale } from 'next-intl/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { getIdentityState } from '@/lib/server/identity';
import { IdentityBadge } from '@/components/site/identity-badge';
import { StartVerificationButton } from './start-button';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Identity.meta' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Identity verification (N2, decision of 2026-11-29: document + selfie + live capture).
// Stripe's page returns here; the status changes only through the webhook.
export default async function VerificationPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const viewer = await requireOnboardedUser();
  const state = await getIdentityState(viewer.id);
  const t = await getTranslations('Identity');
  const format = await getFormatter();
  const status = state.verified ? 'verified' : (state.latest?.status ?? null);

  return (
    <div className="grid gap-6">
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('intro')}</p>
      </header>

      {status === 'verified' ? (
        <section className="grid gap-2 rounded-lg border bg-card p-5" role="status">
          <IdentityBadge verified />
          <h2 className="font-semibold">{t('verifiedTitle')}</h2>
          {state.verifiedAt && (
            <p className="text-sm text-muted-foreground">
              {t('verifiedOn', { date: format.dateTime(new Date(state.verifiedAt), { dateStyle: 'long' }) })}
            </p>
          )}
        </section>
      ) : status === 'processing' ? (
        <section className="grid gap-2 rounded-lg border bg-card p-5" role="status">
          <h2 className="font-semibold">{t('processingTitle')}</h2>
          <p className="text-sm text-muted-foreground">{t('processingBody')}</p>
        </section>
      ) : (
        <section className="grid gap-4 rounded-lg border bg-card p-5">
          {status === 'requires_input' && state.latest?.errorKey && (
            <div role="alert" className="grid gap-1">
              <h2 className="font-semibold">{t('needsInputTitle')}</h2>
              <p className="text-sm text-destructive">{t(`errors.${state.latest.errorKey}`)}</p>
            </div>
          )}
          <div>
            <h2 className="font-semibold">{t('needTitle')}</h2>
            <ul className="mt-2 grid list-disc gap-1 pl-5 text-sm text-muted-foreground">
              <li>{t('need.document')}</li>
              <li>{t('need.camera')}</li>
              <li>{t('need.time')}</li>
            </ul>
          </div>
          <StartVerificationButton retry={status === 'requires_input'} />
        </section>
      )}

      <p className="text-sm text-muted-foreground">{t('privacy')}</p>
    </div>
  );
}
