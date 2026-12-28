import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { cache } from 'react';
import { notFound, permanentRedirect } from 'next/navigation';
import { getFormatter, getTranslations, setRequestLocale } from 'next-intl/server';
import { ChevronLeft, ChevronRight, Flag, ShieldCheck } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { alternatesForPaths } from '@/lib/seo';
import { formatUsd } from '@/lib/format';
import { getCurrentFeeSettings } from '@/lib/server/site';
import { INSTANT_BOOK_MIN_DAYS } from '@/lib/domain/quotes';
import { getPublicListing, getPublicMonth, type PublicListing } from '@/lib/server/public-listings';
import { listProductionTypes } from '@/lib/server/booking-requests';
import { earliestRequestStart, latestRequestDate } from '@/lib/domain/booking-requests';
import { feePercents } from '@/lib/domain/account-display';
import { listingIdFrom, publicDateWindow, PUBLIC_CALENDAR_DAYS, type Locale } from '@/lib/domain/public-listing';
import { addDays, calendarDateIn } from '@/lib/domain/time-zone';
import { IdentityBadge } from '@/components/site/identity-badge';
import { AreaMap } from './area-map';
import { RequestForm } from './request-form';
import { ContactHost } from './contact-host';

// Public listing page (N5; prototype "Ficha del espacio"; docs/explorar.md → Ficha). No session:
// everything comes from lib/server/public-listings.ts, which only returns public data.

type Props = {
  params: Promise<{ locale: string; listing: string }>;
  // date: the day shown; start, hours, people and type: the request form after logging in.
  searchParams: Promise<Record<'date' | 'start' | 'hours' | 'people' | 'type', string | string[] | undefined>>;
};

// The segment is '<slug>-<id>' (readable URL); only the id finds the listing.
const listingFor = cache((segment: string, locale: Locale) => {
  const id = listingIdFrom(segment);
  return id ? getPublicListing(id, locale) : Promise.resolve(null);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, listing: segment } = await params;
  const listing = await listingFor(segment, locale as Locale);
  if (!listing) return {};
  const t = await getTranslations({ locale, namespace: 'PublicListing.meta' });
  const description = listing.description.replace(/\s+/g, ' ').slice(0, 160) || t('fallbackDescription', { type: listing.typeName });
  const cover = listing.photos[0];
  return {
    title: listing.title,
    description,
    alternates: alternatesForPaths({ es: `/listings/${listing.segments.es}`, en: `/listings/${listing.segments.en}` }, locale as Locale),
    openGraph: {
      title: listing.title,
      description,
      type: 'website',
      images: cover ? [{ url: cover.src[1600], width: 1600, height: Math.round((1600 * cover.height) / cover.width) }] : undefined,
    },
  };
}

export default async function PublicListingPage({ params, searchParams }: Props) {
  const { locale, listing: segment } = await params;
  setRequestLocale(locale);
  const listing = await listingFor(segment, locale as Locale);
  if (!listing) notFound();

  const query = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const raw = query.date;
  // Old links (only the id, or the slug of a previous title) move for good to the current URL.
  const current = listing.segments[locale as Locale];
  if (segment !== current) {
    const keep = typeof raw === 'string' ? `?date=${encodeURIComponent(raw)}` : '';
    permanentRedirect(`/${locale}/listings/${current}${keep}`);
  }
  const today = calendarDateIn(new Date());
  const date = publicDateWindow(Array.isArray(raw) ? raw[0] : raw, today);
  const now = new Date();
  const [t, feeSettings, month, productionTypes, format] = await Promise.all([
    getTranslations('PublicListing'),
    getCurrentFeeSettings(),
    listing.hasWeeklyHours ? getPublicMonth(listing, date, now) : Promise.resolve(null),
    listProductionTypes(locale as Locale),
    getFormatter(),
  ]);
  const rates = feePercents(feeSettings);
  // Requests (N6): from 48 h ahead to the day 3 months ahead.
  const firstRequestDay = calendarDateIn(earliestRequestStart(now));
  // Reserva Inmediata (N7 7c): from 10 days ahead; closer dates are normal requests.
  const firstInstantDay = calendarDateIn(new Date(now.getTime() + INSTANT_BOOK_MIN_DAYS * 86_400_000));
  const lastRequestDay = latestRequestDate(today);
  const longDate = (d: string) => format.dateTime(new Date(`${d}T17:00:00Z`), { weekday: 'long', day: 'numeric', month: 'long' });
  const asInt = (v: string | undefined) => (v && /^\d{1,3}$/.test(v) ? Number(v) : undefined);

  const money = (cents: number) => formatUsd(cents, locale, { whole: cents % 100 === 0 });
  const place = listing.zoneName ?? t('allMiami');
  const hostName = listing.host.name ?? t('hostBlock.unnamed');

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 tablet:px-6 desktop:py-10">
      <p className="text-sm text-muted-foreground">
        {t(`kind.${listing.kind}`)} ·{' '}
        {listing.typeSlug ? (
          <Link href={`/miami/${listing.typeSlug}`} className="underline-offset-4 hover:underline">
            {listing.typeName}
          </Link>
        ) : (
          listing.typeName
        )}
        {listing.kind === 'location' && listing.zoneName ? ` · ${listing.zoneName}` : ''}
      </p>
      <h1 className="mt-1 text-3xl font-bold tracking-tight tablet:text-4xl">{listing.title}</h1>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        <IdentityBadge verified />
        {listing.host.founderNumber !== null && (
          <span className="rounded-full border px-2.5 py-1 font-medium">{t('founder', { number: listing.host.founderNumber })}</span>
        )}
        {listing.instantBook && <span className="rounded-full border px-2.5 py-1 font-medium">{t('instantBadge')}</span>}
        {listing.kind === 'location' && listing.capacity !== null && (
          <span className="text-muted-foreground">{t('capacity', { count: listing.capacity })}</span>
        )}
      </div>

      <Gallery listing={listing} alt={(n) => t('photoAlt', { title: listing.title, n, total: listing.photos.length })} empty={t('noPhotos')} />

      <div className="mt-8 grid gap-8 desktop:grid-cols-[minmax(0,1fr)_360px] desktop:items-start">
        <div className="grid min-w-0 gap-8">
          <div className="flex items-center gap-3 border-b pb-6">
            <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-full bg-secondary font-bold text-secondary-foreground">
              {listing.host.initials}
            </span>
            <div className="grid gap-0.5">
              <p className="font-semibold">{t(`hostBlock.${listing.kind}`, { name: hostName })}</p>
              {listing.host.profileId && (
                <Link href={`/hosts/${listing.host.profileId}`} className="text-sm underline underline-offset-4">
                  {t('hostBlock.viewProfile')}
                </Link>
              )}
            </div>
          </div>

          <section className="grid gap-2" lang={listing.textLocale}>
            <p className="whitespace-pre-line text-base leading-7">{listing.description}</p>
            {listing.textLocale !== locale && (
              <p className="text-sm text-muted-foreground" lang={locale}>
                {t(`onlyIn.${listing.textLocale}`)}
              </p>
            )}
          </section>

          <Section title={t('rates.title')}>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-muted text-left">
                  <tr>
                    <th scope="col" className="px-4 py-2 font-medium">{t('rates.type')}</th>
                    <th scope="col" className="px-4 py-2 font-medium">{t('rates.price')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {listing.hourlyPriceCents !== null && (
                    <RateRow label={t('rates.hourly')}>
                      <b>{t('rates.hourlyValue', { price: money(listing.hourlyPriceCents) })}</b>
                      {listing.minHours !== null && <span className="text-muted-foreground"> · {t('rates.minHours', { count: listing.minHours })}</span>}
                    </RateRow>
                  )}
                  {listing.dailyPriceCents !== null && (
                    <RateRow label={t('rates.daily')}>
                      <b>{t('rates.dailyValue', { price: money(listing.dailyPriceCents) })}</b>
                    </RateRow>
                  )}
                  {listing.overtimeHourlyCents !== null && (
                    <RateRow label={t('rates.overtime')}>{t('rates.overtimeValue', { price: money(listing.overtimeHourlyCents) })}</RateRow>
                  )}
                  {listing.cleaningFeeCents !== null && listing.cleaningFeeCents > 0 && (
                    <RateRow label={t('rates.cleaning')}>{t('rates.cleaningValue', { price: money(listing.cleaningFeeCents) })}</RateRow>
                  )}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-sm text-muted-foreground">{t('rates.protectedFee', { fee: rates.clientFee })}</p>
          </Section>

          {(listing.amenities.length > 0 || listing.extras) && (
            <Section title={t('included')}>
              <Chips items={listing.amenities} />
              {listing.extras && (
                <p className="mt-3 whitespace-pre-line text-sm" lang={listing.textLocale}>
                  {listing.extras}
                </p>
              )}
            </Section>
          )}

          {listing.equipment.length > 0 && (
            <Section title={t('equipment')}>
              <Chips items={listing.equipment} />
            </Section>
          )}

          <Details listing={listing} t={t} />

          {listing.rules && (
            <Section title={t('rules')}>
              <p className="whitespace-pre-line rounded-lg bg-muted p-4 text-sm leading-6" lang={listing.textLocale}>
                {listing.rules}
              </p>
            </Section>
          )}

          {listing.kind === 'location' ? (
            <Section title={t('location.title')}>
              {listing.approxCenter && <AreaMap center={listing.approxCenter} place={place} />}
              <p className="mt-2 text-sm text-muted-foreground">
                {listing.zoneName ? t('location.approximate', { zone: listing.zoneName }) : t('location.noZone')}
              </p>
            </Section>
          ) : (
            <Section title={t('serviceZones.title')}>
              {listing.coversAllMiami || listing.serviceZones.length === 0 ? (
                <p className="text-sm">{t('serviceZones.all')}</p>
              ) : (
                <Chips items={listing.serviceZones} />
              )}
            </Section>
          )}
        </div>

        <aside className="grid gap-5 rounded-lg border bg-card p-5 desktop:sticky desktop:top-4">
          <h2 className="text-lg font-semibold">{t('availability.title')}</h2>
          {month ? (
            <>
              <MonthView segment={current} month={month} date={date} today={today} minHours={listing.minHours} />
              {date < firstRequestDay ? (
                <p role="status" className="border-t pt-4 text-sm text-muted-foreground">
                  {t('request.tooSoon', { date: longDate(firstRequestDay) })}
                </p>
              ) : date > lastRequestDay ? (
                <p role="status" className="border-t pt-4 text-sm text-muted-foreground">
                  {t('request.tooFar', { date: longDate(lastRequestDay) })}
                </p>
              ) : (
                <RequestForm
                  key={date}
                  listingId={listing.id}
                  segment={current}
                  date={date}
                  ranges={month.ranges.map((r) => ({ start: r.start.toISOString(), end: r.end.toISOString() }))}
                  minHours={listing.minHours}
                  capacity={listing.capacity}
                  productionTypes={productionTypes}
                  hostName={hostName}
                  now={now.toISOString()}
                  instant={
                    listing.instantBook && listing.hourlyPriceCents
                      ? {
                          hourlyPriceCents: listing.hourlyPriceCents,
                          cleaningFeeCents: listing.cleaningFeeCents,
                          clientBps: feeSettings.clientBps,
                          fromDate: longDate(firstInstantDay),
                        }
                      : null
                  }
                  initial={{ start: one(query.start), hours: asInt(one(query.hours)), people: asInt(one(query.people)), type: one(query.type) }}
                />
              )}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">{t('availability.noHours')}</p>
          )}
          {/* Same conversation as the requests, with the same filter and limit (decision of 2026-12-15). */}
          <ContactHost listingId={listing.id} segment={current} />
          <div className="flex gap-3 rounded-lg bg-protect/10 p-4 text-sm">
            <ShieldCheck className="size-5 shrink-0 text-protect" aria-hidden="true" />
            <div>
              <p className="font-semibold text-protect">{t('protection.title')}</p>
              <p className="mt-1">{t('protection.body')}</p>
            </div>
          </div>
          {/* Report (N5 3c): signed-in people only; the report page asks to log in first. */}
          <Link href={`/report/${listing.id}`} className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground underline-offset-4 hover:underline">
            <Flag className="size-4" aria-hidden="true" />
            {t('report.link')}
          </Link>
        </aside>
      </div>
    </main>
  );

}

async function MonthView({
  segment,
  month,
  date,
  today,
  minHours,
}: {
  segment: string;
  month: NonNullable<Awaited<ReturnType<typeof getPublicMonth>>>;
  date: string;
  today: string;
  minHours: number | null;
}) {
  const [t, format] = await Promise.all([getTranslations('PublicListing'), getFormatter()]);
  const free = new Set(month.freeDays);
  const first = `${month.month}-01`;
  const prevMonthDay = addDays(first, -1);
  const prev = prevMonthDay.slice(0, 7) >= today.slice(0, 7) ? (prevMonthDay.slice(0, 7) === today.slice(0, 7) ? today : `${prevMonthDay.slice(0, 7)}-01`) : null;
  const nextFirst = `${addDays(`${month.month}-28`, 7).slice(0, 7)}-01`;
  const next = nextFirst <= addDays(today, PUBLIC_CALENDAR_DAYS) ? nextFirst : null;
  const dayName = (d: string) => format.dateTime(new Date(`${d}T17:00:00Z`), { weekday: 'long', day: 'numeric', month: 'long' });
  const time = (d: Date) => format.dateTime(d, { hour: 'numeric', minute: '2-digit' });
  const href = (d: string) => `/listings/${segment}?date=${d}`;
  // Only the first letter: CSS capitalize would also turn Spanish "de" into "De".
  const rawMonth = format.dateTime(new Date(`${month.month}-15T17:00:00Z`), { month: 'long', year: 'numeric' });
  const monthLabel = rawMonth.charAt(0).toUpperCase() + rawMonth.slice(1);
  const navClass = 'grid size-11 place-items-center rounded-md border hover:bg-muted';

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-2">
        {prev ? (
          <Link href={href(prev)} scroll={false} className={navClass} aria-label={t('availability.prevMonth')}>
            <ChevronLeft className="size-4" aria-hidden="true" />
          </Link>
        ) : (
          <span className="size-11" />
        )}
        <p className="font-medium">{monthLabel}</p>
        {next ? (
          <Link href={href(next)} scroll={false} className={navClass} aria-label={t('availability.nextMonth')}>
            <ChevronRight className="size-4" aria-hidden="true" />
          </Link>
        ) : (
          <span className="size-11" />
        )}
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs">
        {t('availability.weekdays')
          .split(',')
          .map((d, i) => (
            <span key={i} aria-hidden="true" className="py-1 font-medium text-muted-foreground">
              {d}
            </span>
          ))}
        {month.cells.map((d, i) => {
          if (!d) return <span key={`b${i}`} />;
          const day = Number(d.slice(8));
          const isFree = free.has(d);
          const label = t(isFree ? 'availability.dayLabel' : 'availability.dayLabelBusy', { date: dayName(d) });
          const base = 'grid h-10 place-items-center rounded-md text-sm';
          if (d < today) {
            return (
              <span key={d} className={`${base} text-muted-foreground/50`} aria-hidden="true">
                {day}
              </span>
            );
          }
          return (
            <Link
              key={d}
              href={href(d)}
              scroll={false}
              aria-label={label}
              aria-current={d === date ? 'date' : undefined}
              className={`${base} ${d === date ? 'bg-foreground font-semibold text-background' : isFree ? 'font-semibold hover:bg-muted' : 'text-muted-foreground line-through hover:bg-muted'}`}
            >
              {day}
            </Link>
          );
        })}
      </div>
      <div className="grid gap-2 border-t pt-4 text-sm">
        <p className="font-medium">{t('availability.selected', { date: dayName(date) })}</p>
        {month.ranges.length === 0 ? (
          <p className="text-muted-foreground">{t('availability.none')}</p>
        ) : (
          <ul className="grid gap-1">
            {month.ranges.map((r) => {
              const nextDay = calendarDateIn(new Date(r.end.getTime() - 1)) !== date;
              return (
                <li key={r.start.toISOString()}>
                  {t(nextDay ? 'availability.rangeNextDay' : 'availability.range', { from: time(r.start), to: time(r.end) })}
                </li>
              );
            })}
          </ul>
        )}
        {minHours !== null && minHours > 1 && <p className="text-muted-foreground">{t('availability.minNote', { count: minHours })}</p>}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function RateRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <tr>
      <th scope="row" className="px-4 py-3 text-left font-normal">
        {label}
      </th>
      <td className="px-4 py-3">{children}</td>
    </tr>
  );
}

function Chips({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((item) => (
        <li key={item} className="rounded-full border px-3 py-1 text-sm">
          {item}
        </li>
      ))}
    </ul>
  );
}

function Gallery({ listing, alt, empty }: { listing: PublicListing; alt: (n: number) => string; empty: string }) {
  if (listing.photos.length === 0) {
    return <p className="mt-6 rounded-lg bg-muted p-8 text-center text-sm text-muted-foreground">{empty}</p>;
  }
  // Mobile: a horizontal strip that scrolls inside its box. Tablet and up: cover plus a grid.
  return (
    <ul className="mt-6 flex snap-x gap-2 overflow-x-auto pb-2 tablet:grid tablet:grid-cols-4 tablet:overflow-visible tablet:pb-0">
      {listing.photos.map((p, i) => (
        <li key={p.id} className={`w-[85%] shrink-0 snap-start tablet:w-auto ${i === 0 ? 'tablet:col-span-2 tablet:row-span-2' : ''}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={p.src[800]}
            srcSet={`${p.src[400]} 400w, ${p.src[800]} 800w, ${p.src[1600]} 1600w`}
            sizes={i === 0 ? '(min-width: 600px) 50vw, 85vw' : '(min-width: 600px) 25vw, 85vw'}
            alt={alt(i + 1)}
            width={p.width}
            height={p.height}
            loading={i < 3 ? 'eager' : 'lazy'}
            className="aspect-4/3 h-full w-full rounded-lg object-cover"
          />
        </li>
      ))}
    </ul>
  );
}

function Details({ listing, t }: { listing: PublicListing; t: Awaited<ReturnType<typeof getTranslations<'PublicListing'>>> }) {
  const rows: { label: string; value: ReactNode }[] = [];
  if (listing.kind === 'location' && listing.capacity !== null) rows.push({ label: t('details.capacity'), value: t('capacity', { count: listing.capacity }) });
  if (listing.parking) rows.push({ label: t('details.parking'), value: <span lang={listing.textLocale}>{listing.parking}</span> });
  if (listing.loadingAccess) rows.push({ label: t('details.loading'), value: <span lang={listing.textLocale}>{listing.loadingAccess}</span> });
  const flags = [listing.hasFilmingPermits && t('details.permits'), listing.requiresCoi && t('details.coi')].filter(Boolean) as string[];
  if (rows.length === 0 && flags.length === 0) return null;
  return (
    <Section title={t('details.title')}>
      <dl className="grid gap-3 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="grid gap-1 tablet:grid-cols-[180px_1fr]">
            <dt className="text-muted-foreground">{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
      {flags.length > 0 && (
        <ul className="mt-3 grid gap-1 text-sm">
          {flags.map((f) => (
            <li key={f}>· {f}</li>
          ))}
        </ul>
      )}
    </Section>
  );
}
