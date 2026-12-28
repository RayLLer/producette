import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { formatUsd } from '@/lib/format';
import type { QuoteSummary } from '@/lib/server/quotes';
import { matchesQuoteFilter, QUOTE_FILTERS, type QuoteFilter, type QuoteStatus } from '@/lib/domain/quotes';
import { FavoriteToggle } from './favorite-toggle';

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

/** The filter in ?f=; anything unknown (or favorites for the Host) is "Todas". */
export function parseQuoteFilter(value: string | undefined, side: 'client' | 'host'): QuoteFilter {
  const filter = QUOTE_FILTERS.find((f) => f === value) ?? 'all';
  return side === 'host' && filter === 'favorites' ? 'all' : filter;
}

/**
 * "Mis cotizaciones" (N7 7c; alcance 114): one row per negotiation, filterable by status, and the
 * Client's star. Each row opens its conversation, where the card has the buttons. The chips are
 * links (?f=), so the filter works without JavaScript and survives a reload.
 */
export async function QuoteList({ items, side, filter, basePath }: { items: QuoteSummary[]; side: 'client' | 'host'; filter: QuoteFilter; basePath: string }) {
  const [t, tq, format, locale] = await Promise.all([getTranslations('Quotes.list'), getTranslations('Quotes'), getFormatter(), getLocale()]);
  const filters = QUOTE_FILTERS.filter((f) => side === 'client' || f !== 'favorites');
  const shown = items.filter((q) => matchesQuoteFilter(q.status, q.favorite ?? false, filter));
  const money = (cents: number) => formatUsd(cents, locale);
  const when = (iso: string) => format.dateTime(new Date(iso), { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

  if (items.length === 0) return <p className="rounded-lg border bg-card p-5 text-sm">{t(side === 'client' ? 'emptyClient' : 'emptyHost')}</p>;

  return (
    <div className="grid gap-4">
      <nav aria-label={t('filterLabel')} className="-mx-4 overflow-x-auto px-4 tablet:mx-0 tablet:px-0">
        <ul className="flex gap-2">
          {filters.map((f) => {
            const count = items.filter((q) => matchesQuoteFilter(q.status, q.favorite ?? false, f)).length;
            return (
              <li key={f}>
                <Link
                  href={f === 'all' ? basePath : `${basePath}?f=${f}`}
                  aria-current={f === filter ? 'page' : undefined}
                  className={cn(
                    'inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm font-medium',
                    f === filter ? 'border-foreground bg-foreground text-background' : 'bg-card hover:bg-secondary/40',
                  )}
                >
                  {t(`filters.${f}`)}
                  <span className={cn('text-xs', f === filter ? 'opacity-80' : 'text-muted-foreground')}>{count}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {shown.length === 0 ? (
        <p className="rounded-lg border bg-card p-5 text-sm">{t('emptyFilter')}</p>
      ) : (
        <ul className="grid gap-3">
          {shown.map((q) => {
            const hours = Math.round((new Date(q.endsAt).getTime() - new Date(q.startsAt).getTime()) / 3_600_000);
            const chat = side === 'client' ? `/account/messages/${q.conversationId}` : `/host/messages/${q.conversationId}`;
            return (
              <li key={q.id}>
                <article aria-labelledby={`quote-row-${q.id}`} className="grid gap-3 rounded-lg border bg-card p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {/* The Host's words, in their language (CLAUDE.md: no translation). */}
                      <h2 id={`quote-row-${q.id}`} className="font-semibold">
                        <Link href={chat} className="underline-offset-4 hover:underline">
                          {q.title}
                        </Link>
                      </h2>
                      <p className="text-sm text-muted-foreground">
                        {q.listingTitle}
                        {' · '}
                        {t(side === 'client' ? 'withHost' : 'forClient', { name: q.otherName ?? t('unnamed') })}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', BADGE[q.status])}>{tq(`status.${q.status}`)}</span>
                      {q.favorite !== null && <FavoriteToggle quoteId={q.id} favorite={q.favorite} />}
                    </div>
                  </div>
                  <dl className="grid gap-1 text-sm tablet:grid-cols-2">
                    <div>
                      <dt className="sr-only">{t('when')}</dt>
                      <dd>
                        {when(q.startsAt)} · {tq('form.hoursCount', { count: hours })}
                      </dd>
                    </div>
                    <div className="tablet:text-right">
                      <dt className="sr-only">{t('amount')}</dt>
                      <dd className="font-medium">
                        {side === 'client' ? t('total', { amount: money(q.clientTotalCents) }) : t('net', { amount: money(q.hostNetCents ?? 0), price: money(q.priceCents) })}
                        {q.countered && <span className="font-normal text-muted-foreground"> · {t('countered')}</span>}
                      </dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Link href={chat} className="text-sm font-medium underline underline-offset-4">
                      {t('openChat')}
                    </Link>
                    {q.validUntil && <span className="text-xs text-muted-foreground">{t('validUntil', { date: when(q.validUntil) })}</span>}
                  </div>
                </article>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
