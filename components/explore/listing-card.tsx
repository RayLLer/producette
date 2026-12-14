import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { formatUsd } from '@/lib/format';
import type { ExploreCard } from '@/lib/server/explore';
import type { ExploreRate } from '@/lib/domain/explore';

// One result of Explore (prototype "s-card"). Server component: the whole card is one link to the
// public listing page, carrying the chosen date so the page opens on that day.
export async function ListingCard({ card, rate, date }: { card: ExploreCard; rate: ExploreRate; date: string | null }) {
  const [t, format, locale] = await Promise.all([getTranslations('Explore.card'), getFormatter(), getLocale()]);
  const where =
    'zone' in card.area ? card.area.zone : 'all' in card.area ? t('allMiami') : card.area.zones.slice(0, 2).join(', ') + (card.area.zones.length > 2 ? '…' : '');
  const day = date ? format.dateTime(new Date(`${date}T17:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short' }) : null;
  const price = card.priceCents === null ? null : formatUsd(card.priceCents, locale, { whole: card.priceCents % 100 === 0 });

  return (
    <article className="group relative flex w-full min-w-0 flex-col overflow-hidden rounded-lg border bg-card">
      <div className="relative aspect-4/3 bg-muted">
        {card.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={card.cover.src[800]}
            srcSet={`${card.cover.src[400]} 400w, ${card.cover.src[800]} 800w`}
            sizes="(min-width: 900px) 30vw, (min-width: 600px) 50vw, 100vw"
            alt=""
            width={card.cover.width}
            height={card.cover.height}
            loading="lazy"
            className="h-full w-full object-cover"
          />
        ) : (
          <span className="grid h-full place-items-center text-sm text-muted-foreground">{t('noPhoto')}</span>
        )}
        <span className="absolute left-3 top-3 rounded-full bg-background/90 px-2.5 py-1 text-xs font-medium">{t(card.kind)}</span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="font-semibold leading-snug" lang={card.textLocale}>
          {/* The link covers the whole card; its name is the title. */}
          <Link href={`/listings/${card.segment}${date ? `?date=${date}` : ''}`} className="after:absolute after:inset-0 focus-visible:outline-none">
            {card.title}
          </Link>
        </h3>
        <p className="text-sm text-muted-foreground">
          {[card.typeName, where, card.capacity !== null ? t('upTo', { count: card.capacity }) : null].filter(Boolean).join(' · ')}
        </p>
        <div className="flex flex-wrap gap-1.5 text-xs">
          {card.freeOnDate === true && day && <span className="rounded-full bg-muted px-2 py-0.5 font-medium">{t('freeOn', { date: day })}</span>}
          {card.freeOnDate === false && <span className="rounded-full border border-coral-text/40 px-2 py-0.5 font-medium text-coral-text">{t('busyOn')}</span>}
          {card.founder && <span className="rounded-full border px-2 py-0.5 font-medium">★ {t('founder')}</span>}
        </div>
        {price && (
          <p className="mt-auto pt-1 text-sm">
            <b>{t(rate === 'day' ? 'perDay' : 'perHour', { price })}</b>
            {rate === 'hour' && card.minHours !== null && card.minHours > 1 && <span className="text-muted-foreground"> · {t('minHours', { count: card.minHours })}</span>}
          </p>
        )}
      </div>
      {/* Keyboard focus is shown on the whole card. */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-lg ring-ring group-focus-within:ring-2" />
    </article>
  );
}
