'use client';

import { useId, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { loadStripe, type Appearance } from '@stripe/stripe-js';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { useRouter } from '@/i18n/navigation';
import { SIGNATURE_NAME_MAX, signatureNameError } from '@/lib/domain/contracts';
import { startPaymentAction } from '@/app/[locale]/(app)/contracts/[id]/actions';

// Loaded once per page, and only where the pay form renders. The literal lets Next.js inline it.
const stripePromise = loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? '');

// docs/manual-marca.html: black text and borders; the coral is kept for the one call to action.
const appearance: Appearance = {
  theme: 'stripe',
  variables: {
    colorPrimary: '#0D0F14',
    colorText: '#0D0F14',
    colorBackground: '#FFFFFF',
    borderRadius: '6px',
    spacingUnit: '4px',
  },
};

const field =
  'min-h-11 w-full rounded-md border bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring tablet:text-sm';

type Props = {
  contractId: string;
  /** The total the server rendered from the quote; the PaymentIntent carries the same one. */
  amountCents: number;
  totalLabel: string;
  /** Still waiting for the Client's signature: ask for the name and the "I read it" box. */
  mustSign: boolean;
};

/**
 * "Firmar y pagar" of the Client (N8 8b; alcance 133, 138). The Payment Element is created
 * without a PaymentIntent (deferred mode) with the same settings the server uses, so the card
 * form shows before anything is recorded. On submit: Stripe validates the fields, the server
 * records the signature and returns the PaymentIntent, and Stripe.js confirms it. The page waits
 * for the webhook (ContractLive refreshes it) to show the contract as paid.
 */
export function PayContractForm(props: Props) {
  const locale = useLocale();
  return (
    <Elements
      stripe={stripePromise}
      options={{
        mode: 'payment',
        amount: props.amountCents,
        currency: 'usd',
        // Same as PAYMENT_METHOD_TYPES and SETUP_FUTURE_USAGE in lib/server/payments.ts.
        allowedPaymentMethodTypes: ['card'],
        setupFutureUsage: 'on_session',
        appearance,
        locale: locale === 'en' ? 'en' : 'es',
      }}
    >
      <PayForm {...props} />
    </Elements>
  );
}

function PayForm({ contractId, totalLabel, mustSign }: Props) {
  const t = useTranslations('Contracts.pay');
  const te = useTranslations('Contracts.errors');
  const locale = useLocale();
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();
  const id = useId();
  const [name, setName] = useState('');
  const [agree, setAgree] = useState(false);
  const [ready, setReady] = useState(false);
  // A key of Contracts.errors, or Stripe's own message (already in the page's language).
  const [error, setError] = useState<{ key: string } | { text: string } | null>(null);
  const [step, setStep] = useState<'idle' | 'paying' | 'confirming'>('idle');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!stripe || !elements || step !== 'idle') return;
    if (mustSign) {
      const nameError = signatureNameError(name);
      if (nameError) return setError({ key: nameError });
      if (!agree) return setError({ key: 'agree' });
    }
    setError(null);
    setStep('paying');
    try {
      const checked = await elements.submit();
      if (checked.error) {
        setError(checked.error.message ? { text: checked.error.message } : { key: 'payGeneric' });
        return setStep('idle');
      }
      const started = await startPaymentAction({ id: contractId, name, agree });
      if ('error' in started) {
        setError({ key: started.error });
        setStep('idle');
        return router.refresh();
      }
      const { error: failed } = await stripe.confirmPayment({
        elements,
        clientSecret: started.clientSecret,
        confirmParams: { return_url: `${window.location.origin}/${locale}/contracts/${contractId}?payment=return` },
        redirect: 'if_required',
      });
      if (failed) {
        // Card and validation errors are written for the person; anything else gets ours.
        const shown = failed.type === 'card_error' || failed.type === 'validation_error';
        setError(shown && failed.message ? { text: failed.message } : { key: 'payGeneric' });
        setStep('idle');
        return router.refresh(); // the signature may be recorded already: the page now says so
      }
      setStep('confirming');
      router.refresh();
    } catch {
      setError({ key: 'payGeneric' });
      setStep('idle');
    }
  }

  if (step === 'confirming') {
    return (
      <section className="grid gap-2 rounded-lg border bg-card p-5 text-sm" role="status">
        <h2 className="font-semibold">{t('confirmingTitle')}</h2>
        <p className="text-muted-foreground">{t('confirming')}</p>
      </section>
    );
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 rounded-lg border bg-card p-5" aria-labelledby={`${id}-title`}>
      <div className="grid gap-1">
        <h2 id={`${id}-title`} className="font-semibold">
          {mustSign ? t('title') : t('titlePay')}
        </h2>
        <p className="text-sm text-muted-foreground">{mustSign ? t('hint') : t('hintPay')}</p>
      </div>
      {mustSign && (
        <>
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-name`} className="text-sm font-medium">
              {t('name')}
            </label>
            <input
              id={`${id}-name`}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={SIGNATURE_NAME_MAX}
              autoComplete="name"
              aria-describedby={`${id}-name-hint`}
              aria-invalid={error !== null && 'key' in error && ['required', 'fullName', 'tooLong'].includes(error.key)}
              className={field}
              required
            />
            <p id={`${id}-name-hint`} className="text-xs text-muted-foreground">
              {t('nameHint')}
            </p>
          </div>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              checked={agree}
              onChange={(e) => setAgree(e.target.checked)}
              className="mt-0.5 size-5 shrink-0 accent-foreground"
              aria-invalid={error !== null && 'key' in error && error.key === 'agree'}
            />
            <span>{t('agree')}</span>
          </label>
        </>
      )}
      <div className="min-h-24" data-testid="payment-element">
        <PaymentElement onReady={() => setReady(true)} options={{ layout: 'tabs' }} />
      </div>
      {/* Decision of 2027-01-02: a required notice, no checkbox; paying accepts it. */}
      <p className="text-xs text-muted-foreground">{t('savedCard')}</p>
      <p className="text-xs text-muted-foreground">{t('protected')}</p>
      <button
        type="submit"
        disabled={!stripe || !ready || step !== 'idle'}
        className="min-h-11 rounded-md bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60 tablet:justify-self-start"
      >
        {step === 'paying' ? t('paying') : mustSign ? t('submit', { total: totalLabel }) : t('submitPay', { total: totalLabel })}
      </button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {'text' in error ? error.text : te(error.key as 'generic')}
        </p>
      )}
    </form>
  );
}
