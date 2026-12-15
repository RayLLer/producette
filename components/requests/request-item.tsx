import type { ReactNode } from 'react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { RequestSummary } from '@/lib/server/booking-requests';
import { cn } from '@/lib/utils';

/**
 * One booking request (N6 part 1), as the Client ("Mis solicitudes") or the Host ("Solicitudes")
 * sees it: listing, date and hours, people, production type, the other person and the state.
 * `children` holds the actions (withdraw, decline, open).
 */
export async function RequestItem({
  request: r,
  side,
  titleHref,
  children,
}: {
  request: RequestSummary;
  side: 'client' | 'host';
  titleHref: string;
  children?: ReactNode;
}) {
  const [t, format] = await Promise.all([getTranslations('Requests'), getFormatter()]);
  const when = format.dateTimeRange(r.startsAt, r.endsAt, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const due = format.dateTime(r.responseDueAt, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const hours = Math.round((r.endsAt.getTime() - r.startsAt.getTime()) / 3_600_000);
  const waiting = r.status === 'open' && !r.respondedAt;
  const state =
    r.status === 'open' ? (r.respondedAt ? 'answered' : 'waiting') : r.status === 'expired' ? `expired.${r.expiredReason ?? 'no_response'}` : r.status;

  return (
    <article className="grid gap-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {/* The title as the Host wrote it (CLAUDE.md: original language). */}
          <h2 className="font-semibold">
            <Link href={titleHref} className="underline-offset-4 hover:underline">
              {r.listingTitle}
            </Link>
          </h2>
          <p className="text-sm text-muted-foreground">
            {t(side === 'client' ? 'withHost' : 'fromClient', { name: r.otherName ?? t('unnamed') })}
          </p>
        </div>
        <span
          className={cn(
            'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium',
            waiting ? 'bg-primary/15 text-coral-text' : 'bg-secondary text-secondary-foreground',
          )}
        >
          {t(`status.${state}` as 'status.waiting')}
        </span>
      </div>
      <dl className="grid gap-1 text-sm tablet:grid-cols-2">
        <div>
          <dt className="sr-only">{t('when')}</dt>
          <dd>
            {when} · {t('hours', { count: hours })}
          </dd>
        </div>
        <div>
          <dt className="sr-only">{t('details')}</dt>
          <dd>
            {t('people', { count: r.people })} · {r.productionType}
          </dd>
        </div>
      </dl>
      {waiting && <p className="text-sm text-muted-foreground">{t(side === 'client' ? 'dueClient' : 'dueHost', { date: due })}</p>}
      {children}
    </article>
  );
}
