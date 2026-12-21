'use client';

import { useState, useTransition } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { formatUsd } from '@/lib/format';
import type { QuoteCard } from '@/lib/server/quotes';
import type { QuoteStatus } from '@/lib/domain/quotes';
import { withdrawQuoteAction } from '@/app/[locale]/(app)/host/quotes/actions';

const BADGE: Record<QuoteStatus, string> = {
  draft: 'bg-muted text-muted-foreground',
  sent: 'bg-primary/15 text-coral-text',
  viewed: 'bg-primary/15 text-coral-text',
  countered: 'bg-primary/15 text-coral-text',
  accepted: 'bg-foreground text-background',
  converted: 'bg-foreground text-background',
  rejected: 'bg-muted text-muted-foreground',
  withdrawn: 'bg-muted text-muted-foreground',
  expired: 'bg-muted text-muted-foreground',
};

/**
 * A quote as a card in the chat (N7; alcance 110-116). The same record as "Mis cotizaciones":
 * when its status changes, Realtime tells the thread and the card is read again from the server.
 * The Client sees the price plus the 5% of Pago Protegido; the Host sees the commission and net.
 */
export function QuoteCardView({ card, side }: { card: QuoteCard; side: 'client' | 'host' }) {
  const t = useTranslations('Quotes');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const money = (cents: number) => formatUsd(cents, locale);
  const start = new Date(card.startsAt);
  const end = new Date(card.endsAt);
  const hours = Math.round((end.getTime() - start.getTime()) / 3_600_000);

  function withdraw() {
    setError(null);
    startTransition(async () => {
      const failed = await withdrawQuoteAction(card.id);
      if (failed) setError(failed);
      setConfirming(false);
      router.refresh();
    });
  }

  return (
    <article aria-labelledby={`quote-${card.id}`} className="grid w-full max-w-md overflow-hidden rounded-2xl border bg-card text-sm shadow-sm">
      <header className="flex items-center justify-between gap-3 bg-foreground px-4 py-2.5 text-background">
        <span className="font-semibold">{card.kind === 'counter' ? t('card.counter') : t('card.quote')}</span>
        <span className="font-mono text-xs opacity-80">#{card.id.slice(0, 8).toUpperCase()}</span>
      </header>
      <div className="grid gap-3 p-4">
        <div className="grid gap-0.5">
          {/* The Host's words, in their language (CLAUDE.md: no translation). */}
          <h3 id={`quote-${card.id}`} className="text-base font-semibold">
            {card.title}
          </h3>
          <p className="text-muted-foreground">{card.listingTitle}</p>
          <p>
            {format.dateTime(start, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
            {' · '}
            {t('form.hoursCount', { count: hours })}
          </p>
        </div>

        {card.lines.length > 0 && (
          <ul className="grid gap-1.5 border-t pt-3">
            {card.lines.map((l, i) => (
              <li key={i} className="flex justify-between gap-3">
                <span className="min-w-0">
                  {l.description || t(`lineKinds.${l.kind}`)}
                  <span className="text-muted-foreground">
                    {' · '}
                    {l.quantity} × {money(l.unitCents)}
                  </span>
                </span>
                <span className="shrink-0">{money(l.amountCents)}</span>
              </li>
            ))}
          </ul>
        )}

        {card.note && <p className="whitespace-pre-line rounded-md bg-muted p-3">{card.note}</p>}

        <dl className="grid gap-1.5 border-t pt-3">
          {side === 'client' ? (
            <>
              <div className="flex justify-between gap-3">
                <dt>{t('amounts.price')}</dt>
                <dd>{money(card.priceCents)}</dd>
              </div>
              <div className="flex justify-between gap-3 text-muted-foreground">
                <dt>{t('amounts.protection')}</dt>
                <dd>{money(card.clientFeeCents)}</dd>
              </div>
              <div className="flex justify-between gap-3 text-base font-semibold">
                <dt>{t('amounts.clientTotal')}</dt>
                <dd>{money(card.clientTotalCents)}</dd>
              </div>
            </>
          ) : (
            <>
              <div className="flex justify-between gap-3">
                <dt>{t('amounts.price')}</dt>
                <dd>{money(card.priceCents)}</dd>
              </div>
              {card.host && (
                <>
                  <div className="flex justify-between gap-3 text-muted-foreground">
                    <dt>{t('amounts.commission', { percent: card.host.platformBps / 100 })}</dt>
                    <dd>−{money(card.host.platformFeeCents)}</dd>
                  </div>
                  <div className="flex justify-between gap-3 text-base font-semibold">
                    <dt>{t('amounts.net')}</dt>
                    <dd>{money(card.host.hostNetCents)}</dd>
                  </div>
                </>
              )}
              <p className="text-xs text-muted-foreground">{t('card.clientPays', { total: money(card.clientTotalCents) })}</p>
            </>
          )}
        </dl>

        {card.clause && (
          <div className="grid gap-0.5 border-t pt-3">
            <p className="text-xs font-semibold">{t('card.clause')}</p>
            <p className="whitespace-pre-line">{card.clause}</p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <span className={cn('rounded-full px-2.5 py-1 text-xs font-semibold', BADGE[card.status])}>{t(`status.${card.status}`)}</span>
          {card.validUntil && (card.status === 'sent' || card.status === 'viewed') && (
            <span className="text-xs text-muted-foreground">
              {t('card.validUntil', { date: format.dateTime(new Date(card.validUntil), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) })}
            </span>
          )}
        </div>

        {card.canWithdraw &&
          (confirming ? (
            <div className="grid gap-2 rounded-md bg-muted p-3">
              <p>{t('card.withdrawConfirm')}</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={withdraw}
                  disabled={pending}
                  className="min-h-11 rounded-md border border-destructive/50 bg-card px-4 font-medium text-destructive hover:bg-destructive/10 disabled:opacity-60"
                >
                  {pending ? t('card.withdrawing') : t('card.withdrawYes')}
                </button>
                <button type="button" onClick={() => setConfirming(false)} disabled={pending} className="min-h-11 rounded-md border bg-card px-4 font-medium hover:bg-secondary/40">
                  {t('card.withdrawNo')}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirming(true)} className="min-h-11 justify-self-start rounded-md border px-4 font-medium hover:bg-secondary/40">
              {t('card.withdraw')}
            </button>
          ))}
        {error && (
          <p role="alert" className="text-destructive">
            {t(`errors.${error}` as 'errors.generic', { min: money(100) })}
          </p>
        )}
      </div>
    </article>
  );
}
