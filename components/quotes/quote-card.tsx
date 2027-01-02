'use client';

import { useId, useState, useTransition, type ReactNode } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { formatUsd } from '@/lib/format';
import type { QuoteCard } from '@/lib/server/quotes';
import { FavoriteToggle } from './favorite-toggle';
import { COUNTER_NOTE_MAX, QUOTE_CLAUSE_MAX, REJECT_NOTE_MAX, REJECT_REASONS, type QuoteStatus, type RejectReason } from '@/lib/domain/quotes';
import { feesAtRates } from '@/lib/domain/fees';
import { centsToDollarsInput, dollarsToCents } from '@/lib/domain/listings';
import { withdrawQuoteAction } from '@/app/[locale]/(app)/host/quotes/actions';
import { acceptQuoteAction, answerCounterAction, counterQuoteAction, rejectQuoteAction } from '@/app/[locale]/(app)/quote-actions';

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

type Mode = 'withdraw' | 'accept' | 'reject' | 'counter' | 'acceptCounter' | 'declineCounter' | null;

const button = 'min-h-11 rounded-md border bg-card px-4 font-medium hover:bg-secondary/40 disabled:opacity-60';
// The chat's "Enviar" is the screen's coral button (brand: one per screen); accepting is dark.
const strong = 'min-h-11 rounded-md bg-foreground px-4 font-medium text-background hover:bg-foreground/90 disabled:opacity-60';
const danger = 'min-h-11 rounded-md border border-destructive/50 bg-card px-4 font-medium text-destructive hover:bg-destructive/10 disabled:opacity-60';
const field = 'min-h-11 w-full rounded-md border bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring tablet:text-sm';

/**
 * A quote or a counter-offer as a card in the chat (N7; alcance 110-116). The same record as
 * "Mis cotizaciones": when its status changes, Realtime tells the thread and the card is read
 * again from the server. The Client sees the price plus the 5% of Pago Protegido and, while the
 * quote is open, Aceptar, Contraofertar and Rechazar; the Host sees the commission and net,
 * Retirar on a quote and Aceptar or Declinar on a counter-offer (7b).
 */
export function QuoteCardView({ card, side }: { card: QuoteCard; side: 'client' | 'host' }) {
  const t = useTranslations('Quotes');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const id = useId();
  const [mode, setMode] = useState<Mode>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [reason, setReason] = useState<RejectReason | ''>('');
  const [rejectNote, setRejectNote] = useState('');
  const [price, setPrice] = useState(centsToDollarsInput(card.priceCents));
  const [note, setNote] = useState('');
  const [clause, setClause] = useState(card.clause ?? '');
  const money = (cents: number) => formatUsd(cents, locale);
  const when = (iso: string) => format.dateTime(new Date(iso), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const start = new Date(card.startsAt);
  const hours = Math.round((new Date(card.endsAt).getTime() - start.getTime()) / 3_600_000);
  const folio = (quoteId: string) => quoteId.slice(0, 8).toUpperCase();
  const active = card.status === 'sent' || card.status === 'viewed';

  // Counter-offer preview: what the Client would pay, at the rate frozen on the quote.
  const counterCents = dollarsToCents(price);
  const counterPreview = counterCents !== null && counterCents > 0 ? feesAtRates(counterCents, { clientBps: card.clientBps, platformBps: 0 }) : null;

  function act(action: () => Promise<string | null>) {
    setError(null);
    startTransition(async () => {
      const failed = await action();
      if (failed) setError(failed);
      else setMode(null);
      router.refresh();
    });
  }

  const cancel = (
    <button type="button" onClick={() => setMode(null)} disabled={pending} className={button}>
      {t('card.cancel')}
    </button>
  );

  /** A confirmation with its yes button and Cancelar. */
  const confirm = (text: ReactNode, yes: ReactNode, onYes: () => void, style: string) => (
    <div className="grid gap-2 rounded-md bg-muted p-3">
      <p>{text}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onYes} disabled={pending} className={style}>
          {yes}
        </button>
        {cancel}
      </div>
    </div>
  );

  return (
    <article aria-labelledby={`quote-${card.id}`} className="grid w-full max-w-md overflow-hidden rounded-2xl border bg-card text-sm shadow-sm">
      <header className="flex items-center justify-between gap-3 bg-foreground px-4 py-2.5 text-background">
        <span className="font-semibold">{card.kind === 'counter' ? t('card.counter') : t('card.quote')}</span>
        <span className="flex items-center gap-1">
          <span className="font-mono text-xs opacity-80">#{folio(card.id)}</span>
          {card.favorite !== null && <FavoriteToggle quoteId={card.id} favorite={card.favorite} tone="dark" />}
        </span>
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
          {card.previous && (
            <p className="text-muted-foreground">{t('card.counterOf', { folio: folio(card.previous.id), price: money(card.previous.priceCents) })}</p>
          )}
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

        {/* The Client's note on a counter-offer, in its original language. */}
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
          {card.validUntil && active && (
            <span className="text-xs text-muted-foreground">
              {card.kind === 'counter'
                ? t(side === 'host' ? 'card.counterDueHost' : 'card.counterDueClient', { date: when(card.validUntil) })
                : t('card.validUntil', { date: when(card.validUntil) })}
            </span>
          )}
        </div>

        {/* Its contract (N8): where it stands and the way to it. */}
        {card.contract && (
          <div className="grid gap-2 rounded-md bg-muted p-3">
            {/* black, not coral: a thread may show several cards at once */}
            <p className="font-medium">{t('contract.title')}</p>
            <p>
              {t(`contract.${side}.${card.contract.status}`, {
                date: when(card.contract.status === 'awaiting_host' ? card.contract.hostSignDueAt : card.contract.expiresAt),
              })}
            </p>
            {card.contract.ready ? (
              <Link
                href={`/contracts/${card.contract.id}`}
                className={cn(
                  'inline-flex items-center justify-self-start',
                  (side === 'host' && card.contract.status === 'awaiting_host') ||
                    (side === 'client' && (card.contract.status === 'awaiting_client' || card.contract.status === 'awaiting_payment'))
                    ? strong
                    : button,
                )}
              >
                {side === 'host' && card.contract.status === 'awaiting_host'
                  ? t('contract.sign')
                  : side === 'client' && card.contract.status === 'awaiting_client'
                    ? t('contract.signAndPay')
                    : side === 'client' && card.contract.status === 'awaiting_payment'
                      ? t('contract.pay')
                      : t('contract.open')}
              </Link>
            ) : (
              card.contract.status !== 'expired' && <p className="text-xs text-muted-foreground">{t('contract.preparing')}</p>
            )}
          </div>
        )}

        {card.status === 'rejected' && (card.rejectReason || card.rejectNote) && (
          <div className="grid gap-1 rounded-md bg-muted p-3">
            {card.rejectReason && <p>{t('card.rejectedBecause', { reason: t(`rejectReasonsShort.${card.rejectReason}`) })}</p>}
            {card.rejectNote && <p className="whitespace-pre-line">{card.rejectNote}</p>}
          </div>
        )}

        {/* The Host: withdraw a quote. */}
        {card.canWithdraw &&
          (mode === 'withdraw' ? (
            confirm(t('card.withdrawConfirm'), pending ? t('card.withdrawing') : t('card.withdrawYes'), () => act(() => withdrawQuoteAction(card.id)), danger)
          ) : mode === null ? (
            <button type="button" onClick={() => setMode('withdraw')} className={cn(button, 'justify-self-start')}>
              {t('card.withdraw')}
            </button>
          ) : null)}

        {/* The Client: accept, counter-offer or reject a quote. */}
        {card.canAnswer && side === 'client' && (
          <>
            {mode === null && (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setMode('accept')} className={strong}>
                  {t('card.accept')}
                </button>
                <button type="button" onClick={() => setMode('counter')} className={button}>
                  {t('card.counterAction')}
                </button>
                <button type="button" onClick={() => setMode('reject')} className={button}>
                  {t('card.reject')}
                </button>
              </div>
            )}
            {mode === 'accept' &&
              confirm(
                t('card.acceptConfirm', { total: money(card.clientTotalCents) }),
                pending ? t('card.accepting') : t('card.acceptYes'),
                () => act(() => acceptQuoteAction(card.id)),
                strong,
              )}
            {mode === 'reject' && (
              <form
                className="grid gap-3 rounded-md bg-muted p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  act(() => rejectQuoteAction({ id: card.id, reason: reason || null, note: rejectNote }));
                }}
              >
                <div className="grid gap-1.5">
                  <label htmlFor={`${id}-reason`} className="font-medium">
                    {t('card.rejectReason')}
                  </label>
                  <select id={`${id}-reason`} value={reason} onChange={(e) => setReason(e.target.value as RejectReason | '')} className={field}>
                    <option value="">{t('card.reasonNone')}</option>
                    {REJECT_REASONS.map((r) => (
                      <option key={r} value={r}>
                        {t(`rejectReasons.${r}`)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <label htmlFor={`${id}-reject-note`} className="font-medium">
                    {t('card.rejectNote')}
                  </label>
                  <textarea
                    id={`${id}-reject-note`}
                    value={rejectNote}
                    maxLength={REJECT_NOTE_MAX}
                    rows={2}
                    onChange={(e) => setRejectNote(e.target.value)}
                    className={cn(field, 'py-2')}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={pending} className={danger}>
                    {pending ? t('card.rejecting') : t('card.rejectYes')}
                  </button>
                  {cancel}
                </div>
              </form>
            )}
            {mode === 'counter' && (
              <form
                className="grid gap-3 rounded-md bg-muted p-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (counterCents === null) return setError('belowMinimum');
                  act(() => counterQuoteAction({ id: card.id, priceCents: counterCents, note, clause }));
                }}
              >
                <div className="grid gap-0.5">
                  <p className="font-semibold">{t('card.counterTitle')}</p>
                  <p className="text-xs text-muted-foreground">{t('card.counterHint')}</p>
                </div>
                <div className="grid gap-1.5">
                  <label htmlFor={`${id}-price`} className="font-medium">
                    {t('card.counterPrice')}
                  </label>
                  <input id={`${id}-price`} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className={field} required />
                  {counterPreview && (
                    <p className="text-xs text-muted-foreground" aria-live="polite">
                      {t('card.counterTotal', { total: money(counterPreview.clientTotalInCents), percent: card.clientBps / 100 })}
                    </p>
                  )}
                </div>
                <div className="grid gap-1.5">
                  <label htmlFor={`${id}-note`} className="font-medium">
                    {t('card.counterNote')}
                  </label>
                  <textarea
                    id={`${id}-note`}
                    value={note}
                    maxLength={COUNTER_NOTE_MAX}
                    rows={2}
                    onChange={(e) => setNote(e.target.value)}
                    className={cn(field, 'py-2')}
                  />
                </div>
                <div className="grid gap-1.5">
                  <label htmlFor={`${id}-clause`} className="font-medium">
                    {t('card.counterClause')}
                  </label>
                  <textarea
                    id={`${id}-clause`}
                    value={clause}
                    maxLength={QUOTE_CLAUSE_MAX}
                    rows={3}
                    onChange={(e) => setClause(e.target.value)}
                    aria-describedby={`${id}-clause-hint`}
                    className={cn(field, 'py-2')}
                  />
                  <p id={`${id}-clause-hint`} className="text-xs text-muted-foreground">
                    {t('card.counterClauseHint')}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="submit" disabled={pending} className={strong}>
                    {pending ? t('card.counterSending') : t('card.counterSend')}
                  </button>
                  {cancel}
                </div>
              </form>
            )}
          </>
        )}

        {/* The Host: accept or decline a counter-offer. */}
        {card.canAnswer && side === 'host' && (
          <>
            {mode === null && (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setMode('acceptCounter')} className={strong}>
                  {t('card.acceptCounter')}
                </button>
                <button type="button" onClick={() => setMode('declineCounter')} className={button}>
                  {t('card.declineCounter')}
                </button>
              </div>
            )}
            {mode === 'acceptCounter' &&
              confirm(
                t('card.acceptCounterConfirm', {
                  price: money(card.priceCents),
                  total: money(card.clientTotalCents),
                  net: money(card.host?.hostNetCents ?? 0),
                }),
                pending ? t('card.saving') : t('card.acceptYes'),
                () => act(() => answerCounterAction(card.id, 'accept')),
                strong,
              )}
            {mode === 'declineCounter' &&
              confirm(
                t('card.declineCounterConfirm'),
                pending ? t('card.saving') : t('card.declineYes'),
                () => act(() => answerCounterAction(card.id, 'decline')),
                danger,
              )}
          </>
        )}

        {error && (
          <p role="alert" className="text-destructive">
            {t(`errors.${error}` as 'errors.generic', { min: money(100) })}
          </p>
        )}
      </div>
    </article>
  );
}
