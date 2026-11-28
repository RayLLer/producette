'use client';

import { useId, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { formatUsd } from '@/lib/format';
import { calculateFees, type FeeSettings } from '@/lib/domain/fees';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

// Public calculators. They only illustrate: amounts are always recalculated on the server
// from the stored quote (CLAUDE.md → Dinero). Same rounding as lib/domain/fees.ts.

function toCents(value: string): number {
  const dollars = Number(value.replace(/[^\d.]/g, ''));
  return Number.isFinite(dollars) && dollars > 0 ? Math.round(Math.min(dollars, 10_000_000) * 100) : 0;
}

export function ProtectedFeeCalculator({ settings, clientFee }: { settings: FeeSettings; clientFee: string }) {
  const t = useTranslations('Pricing.calculator');
  const locale = useLocale();
  const id = useId();
  const [price, setPrice] = useState('3400');
  const fees = calculateFees({
    priceInCents: toCents(price),
    settings,
    hostIsFounder: false,
    clientReferredByThisHost: false,
  });
  const money = (cents: number) => formatUsd(cents, locale);

  return (
    <section className="rounded-lg border bg-card p-6">
      <h2 className="text-xl font-bold">{t('title')}</h2>
      <div className="mt-4 grid gap-2">
        <Label htmlFor={id}>{t('price')}</Label>
        <Input
          id={id}
          inputMode="decimal"
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          className="h-11 max-w-60"
        />
      </div>
      <dl className="mt-4 grid gap-2 text-sm" aria-live="polite">
        <div className="flex justify-between gap-4">
          <dt className="text-muted-foreground">{t('fee', { clientFee })}</dt>
          <dd>{money(fees.clientFeeInCents)}</dd>
        </div>
        <div className="flex justify-between gap-4 border-t pt-2 font-semibold">
          <dt>{t('total')}</dt>
          <dd>{money(fees.clientTotalInCents)}</dd>
        </div>
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">{t('note', { clientFee })}</p>
    </section>
  );
}

export function EarningsCalculator({ settings, founderFee }: { settings: FeeSettings; founderFee: string }) {
  const t = useTranslations('BecomeHost.earnings');
  const locale = useLocale();
  const rateId = useId();
  const hoursId = useId();
  const [rate, setRate] = useState('150');
  const [hours, setHours] = useState('20');
  const hoursNumber = Math.min(Math.max(Math.floor(Number(hours) || 0), 0), 744);
  const priceInCents = toCents(rate) * hoursNumber;
  const regular = calculateFees({ priceInCents, settings, hostIsFounder: false, clientReferredByThisHost: false });
  const founder = calculateFees({ priceInCents, settings, hostIsFounder: true, clientReferredByThisHost: false });
  const money = (cents: number) => formatUsd(cents, locale, { whole: true });

  return (
    <section className="rounded-lg border bg-card p-6">
      <h2 className="text-xl font-bold">{t('title')}</h2>
      <div className="mt-4 grid gap-4 tablet:grid-cols-2">
        <div className="grid gap-2">
          <Label htmlFor={rateId}>{t('rate')}</Label>
          <Input id={rateId} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} className="h-11" />
        </div>
        <div className="grid gap-2">
          <Label htmlFor={hoursId}>{t('hours')}</Label>
          <Input id={hoursId} inputMode="numeric" value={hours} onChange={(e) => setHours(e.target.value)} className="h-11" />
        </div>
      </div>
      <dl className="mt-4 grid gap-2" aria-live="polite">
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-sm text-muted-foreground">{t('result')}</dt>
          <dd className="text-2xl font-bold">{money(regular.hostNetInCents)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-4 text-sm">
          <dt className="text-muted-foreground">{t('founder', { founderFee })}</dt>
          <dd className="font-semibold">{money(founder.hostNetInCents)}</dd>
        </div>
      </dl>
      <p className="mt-3 text-xs text-muted-foreground">{t('note')}</p>
    </section>
  );
}
