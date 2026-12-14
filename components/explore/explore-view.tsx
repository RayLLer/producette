import type { ReactNode } from 'react';
import Form from 'next/form';
import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { List, Map as MapIcon, ShieldCheck, SlidersHorizontal, X } from 'lucide-react';
import { Link } from '@/i18n/navigation';
import { formatUsd } from '@/lib/format';
import { exploreOptions, searchListings } from '@/lib/server/explore';
import {
  CAPACITY_OPTIONS,
  DEFAULT_FILTERS,
  MAX_PRICE_OPTIONS,
  SEARCH_MAX_LENGTH,
  activeFilterCount,
  explorePath,
  type ExploreFilters,
} from '@/lib/domain/explore';
import { PUBLIC_CALENDAR_DAYS, type Locale } from '@/lib/domain/public-listing';
import { addDays, calendarDateIn } from '@/lib/domain/time-zone';
import { ExploreMapLazy } from '@/components/map/explore-map-lazy';
import type { ExploreMapPin } from '@/components/map/explore-map';
import { ListingCard } from './listing-card';

// Explore (N5; prototype "Explorar"; docs/explorar.md → Explorar). Every filter is a link or a
// GET form, so it works without JavaScript and each search has its own URL. A type with an active
// category page lives at /miami/<slug> instead of /explore?type= (explorePath). The only coral
// button is "Buscar".

export async function ExploreView({ filters, heading }: { filters: ExploreFilters; heading: ReactNode }) {
  const locale = (await getLocale()) as Locale;
  const [t, format, result, options] = await Promise.all([
    getTranslations('Explore'),
    getFormatter(),
    searchListings(filters, locale),
    exploreOptions(locale),
  ]);
  const today = calendarDateIn(new Date());
  const slugOf = (key: string) => options.types.find((x) => x.key === key)?.slug ?? null;
  const href = (changes: Partial<ExploreFilters> = {}) => explorePath(filters, changes, slugOf);
  const typeSlug = filters.type ? slugOf(filters.type) : null;
  const basePath = typeSlug ? `/miami/${typeSlug}` : '/explore';
  // A tab keeps the chosen type when the type belongs to it (a loft stays a loft under Locaciones).
  const typeKind = options.types.find((x) => x.key === filters.type)?.kind ?? filters.kind;
  const dollars = (n: number) => formatUsd(n * 100, locale, { whole: true });
  const dayLabel = (d: string) => format.dateTime(new Date(`${d}T17:00:00Z`), { weekday: 'long', day: 'numeric', month: 'long' });
  const zoneName = options.zones.find((z) => z.key === filters.zone)?.name ?? filters.zone;

  const chips: { label: string; remove: Partial<ExploreFilters> }[] = [];
  if (filters.q) chips.push({ label: t('results.chip.q', { q: filters.q }), remove: { q: '' } });
  if (filters.zone) chips.push({ label: t('results.chip.zone', { zone: zoneName ?? '' }), remove: { zone: null } });
  if (filters.cap !== null) chips.push({ label: t('results.chip.cap', { count: filters.cap }), remove: { cap: null } });
  if (filters.max !== null) chips.push({ label: t('results.chip.max', { price: dollars(filters.max) }), remove: { max: null } });
  if (filters.date) chips.push({ label: t('results.chip.date', { date: dayLabel(filters.date) }), remove: { date: null } });
  if (filters.busy) chips.push({ label: t('results.chip.busy'), remove: { busy: false } });
  const filterCount = activeFilterCount(filters);
  const clearHref = href({ ...DEFAULT_FILTERS, kind: filters.kind, type: filters.type, sort: filters.sort, view: filters.view });
  const onMap = filters.view === 'map';

  const filterPanel = <FilterPanel filters={filters} href={href} options={options} dollars={dollars} t={t} />;

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 tablet:px-6 desktop:py-10">
      {heading}

      {/* Search bar: text, date and zone. The other filters travel as hidden fields. */}
      <Form action={`/${locale}${basePath}`} className="mt-6 grid gap-3 rounded-lg border bg-card p-3 tablet:grid-cols-[minmax(0,1fr)_170px_190px_auto] tablet:items-end">
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
          {t('search.label')}
          <input
            name="q"
            defaultValue={filters.q}
            maxLength={SEARCH_MAX_LENGTH}
            placeholder={t('search.placeholder')}
            autoComplete="off"
            className="h-11 rounded-md border bg-background px-3 text-base text-foreground"
          />
        </label>
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
          {t('search.date')}
          <input
            type="date"
            name="date"
            defaultValue={filters.date ?? ''}
            min={today}
            max={addDays(today, PUBLIC_CALENDAR_DAYS)}
            className="h-11 rounded-md border bg-background px-3 text-base text-foreground"
          />
        </label>
        <label className="grid gap-1 text-xs font-medium text-muted-foreground">
          {t('search.zone')}
          <select name="zone" defaultValue={filters.zone ?? ''} className="h-11 rounded-md border bg-background px-3 text-base text-foreground">
            <option value="">{t('search.anyZone')}</option>
            {options.zones.map((z) => (
              <option key={z.key} value={z.key}>
                {z.name}
              </option>
            ))}
          </select>
        </label>
        {filters.kind !== 'all' && <input type="hidden" name="kind" value={filters.kind} />}
        {filters.type && !typeSlug && <input type="hidden" name="type" value={filters.type} />}
        {filters.cap !== null && <input type="hidden" name="cap" value={filters.cap} />}
        {filters.rate !== 'hour' && <input type="hidden" name="rate" value={filters.rate} />}
        {filters.max !== null && <input type="hidden" name="max" value={filters.max} />}
        {filters.busy && <input type="hidden" name="busy" value="1" />}
        {filters.sort !== 'default' && <input type="hidden" name="sort" value={filters.sort} />}
        {onMap && <input type="hidden" name="view" value="map" />}
        <button type="submit" className="h-11 rounded-md bg-primary px-6 font-semibold text-primary-foreground hover:bg-primary/90">
          {t('search.submit')}
        </button>
      </Form>

      <nav aria-label={t('tabs.label')} className="mt-6 flex gap-1 overflow-x-auto border-b">
        {(['all', 'location', 'service'] as const).map((k) => (
          <Link
            key={k}
            href={href({ kind: k, type: k === 'all' || k === typeKind ? filters.type : null })}
            aria-current={filters.kind === k ? 'page' : undefined}
            className={`-mb-px inline-flex min-h-11 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-medium ${filters.kind === k ? 'border-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            {t(`tabs.${k}`)}
            <span className="rounded-full bg-muted px-2 text-xs">{result.counts[k]}</span>
          </Link>
        ))}
      </nav>

      <div className="mt-6 grid gap-6 desktop:grid-cols-[260px_minmax(0,1fr)] desktop:items-start">
        <aside aria-label={t('filters.toggle')} className="hidden desktop:block">
          {filterPanel}
        </aside>

        <div className="min-w-0">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-2xl font-bold">{t('results.count', { count: result.total })}</h2>
              <p className="text-sm text-muted-foreground">
                {filters.date ? t(filters.busy ? 'results.busyToo' : 'results.freeOn', { date: dayLabel(filters.date) }) : t('results.anyDate')} ·{' '}
                {t(filters.rate === 'day' ? 'results.perDay' : 'results.perHour')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <nav aria-label={t('view.label')} className="flex gap-1 rounded-md border p-1 text-sm">
                {(['list', 'map'] as const).map((v) => (
                  <Link
                    key={v}
                    href={href({ view: v })}
                    aria-current={filters.view === v ? 'true' : undefined}
                    className={`inline-flex min-h-9 items-center gap-1.5 rounded px-3 ${filters.view === v ? 'bg-foreground text-background' : 'hover:bg-muted'}`}
                  >
                    {v === 'list' ? <List className="size-4" aria-hidden="true" /> : <MapIcon className="size-4" aria-hidden="true" />}
                    {t(`view.${v}`)}
                  </Link>
                ))}
              </nav>
              {!onMap && (
                <nav aria-label={t('results.sortLabel')} className="flex flex-wrap gap-1 rounded-md border p-1 text-sm">
                  {(['default', 'price', 'rating'] as const).map((s) => (
                    <Link
                      key={s}
                      href={href({ sort: s })}
                      aria-current={filters.sort === s ? 'true' : undefined}
                      className={`inline-flex min-h-9 items-center rounded px-3 ${filters.sort === s ? 'bg-foreground text-background' : 'hover:bg-muted'}`}
                    >
                      {t(`results.sort.${s}`)}
                    </Link>
                  ))}
                </nav>
              )}
            </div>
          </div>

          <details className="mt-4 rounded-lg border bg-card desktop:hidden">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 font-medium">
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              {filterCount ? t('filters.toggleCount', { count: filterCount }) : t('filters.toggle')}
            </summary>
            <div className="border-t p-4">{filterPanel}</div>
          </details>

          {chips.length > 0 && (
            <ul className="mt-4 flex flex-wrap gap-2">
              {chips.map((c) => (
                <li key={c.label}>
                  <Link
                    href={href(c.remove)}
                    aria-label={t('results.removeFilter', { filter: c.label })}
                    className="inline-flex min-h-9 items-center gap-1 rounded-full border bg-card px-3 text-sm hover:bg-muted"
                  >
                    {c.label}
                    <X className="size-3.5" aria-hidden="true" />
                  </Link>
                </li>
              ))}
              <li>
                <Link href={clearHref} className="inline-flex min-h-9 items-center px-2 text-sm underline underline-offset-4">
                  {t('results.clear')}
                </Link>
              </li>
            </ul>
          )}

          {!onMap && <p className="mt-4 text-xs text-muted-foreground">{t(`results.sortNote.${filters.sort}`)}</p>}

          {onMap ? (
            <MapResults
              pins={result.points.map((p) => ({
                id: p.id,
                href: `/${locale}/listings/${p.segment}${filters.date ? `?date=${filters.date}` : ''}`,
                title: p.title,
                priceLabel: p.priceCents === null ? null : formatUsd(p.priceCents, locale, { whole: true }),
                lat: p.lat,
                lng: p.lng,
              }))}
              services={filters.kind === 'location' ? 0 : result.counts.service}
              listHref={href({ view: 'list' })}
              t={t}
            />
          ) : result.cards.length === 0 ? (
            <div className="mt-6 grid justify-items-center gap-2 rounded-lg bg-muted p-10 text-center">
              <p className="font-semibold">{t('results.emptyTitle')}</p>
              <p className="text-sm text-muted-foreground">{t('results.emptyBody')}</p>
              {filterCount > 0 && (
                <Link href={clearHref} className="mt-2 inline-flex min-h-11 items-center rounded-md border bg-background px-4 text-sm font-medium">
                  {t('results.clear')}
                </Link>
              )}
            </div>
          ) : (
            <ul className="mt-4 grid gap-4 tablet:grid-cols-2">
              {result.cards.map((card) => (
                <li key={card.id} className="flex">
                  <ListingCard card={card} rate={filters.rate} date={filters.date} />
                </li>
              ))}
            </ul>
          )}

          {!onMap && result.pages > 1 && (
            <nav aria-label={t('pagination.label')} className="mt-8 flex items-center justify-between gap-2 text-sm">
              {result.page > 1 ? (
                <Link href={href({ page: result.page - 1 })} className="inline-flex min-h-11 items-center rounded-md border px-4">
                  {t('pagination.prev')}
                </Link>
              ) : (
                <span />
              )}
              <span className="text-muted-foreground">{t('pagination.page', { page: result.page, pages: result.pages })}</span>
              {result.page < result.pages ? (
                <Link href={href({ page: result.page + 1 })} className="inline-flex min-h-11 items-center rounded-md border px-4">
                  {t('pagination.next')}
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </div>
      </div>
    </main>
  );
}

type T = Awaited<ReturnType<typeof getTranslations<'Explore'>>>;

/** Map view: the approximate area of every matching location. Services cover zones, not a place. */
function MapResults({
  pins,
  services,
  listHref,
  t,
}: {
  pins: ExploreMapPin[];
  services: number;
  listHref: string;
  t: T;
}) {
  return (
    <div className="mt-4 grid gap-3">
      {pins.length > 0 ? (
        <ExploreMapLazy
          pins={pins}
          label={t('view.mapLabel', { count: pins.length })}
          unavailableLabel={t('view.unavailable')}
          openLabel={t('view.open')}
          className="h-[60vh] min-h-80 w-full overflow-hidden rounded-lg border"
        />
      ) : (
        <div className="grid justify-items-center gap-2 rounded-lg bg-muted p-10 text-center">
          <p className="font-semibold">{t('view.noLocations')}</p>
        </div>
      )}
      <p className="text-xs text-muted-foreground">{t('view.areaNote')}</p>
      {services > 0 && (
        <p className="text-sm">
          {t('view.servicesNote', { count: services })}{' '}
          <Link href={listHref} className="font-medium underline underline-offset-4">
            {t('view.seeList')}
          </Link>
        </p>
      )}
    </div>
  );
}

function FilterPanel({
  filters,
  href,
  options,
  dollars,
  t,
}: {
  filters: ExploreFilters;
  href: (changes?: Partial<ExploreFilters>) => string;
  options: Awaited<ReturnType<typeof exploreOptions>>;
  dollars: (n: number) => string;
  t: T;
}) {
  const kinds = filters.kind === 'all' ? (['location', 'service'] as const) : ([filters.kind] as const);
  return (
    <div className="grid gap-6">
      <FilterGroup title={t('filters.type')}>
        <Pill href={href({ type: null })} on={filters.type === null}>
          {t('filters.anyType')}
        </Pill>
      </FilterGroup>
      {kinds.map((kind) => (
        <FilterGroup key={kind} title={t(kind === 'location' ? 'filters.locations' : 'filters.services')} sub>
          {options.types
            .filter((type) => type.kind === kind)
            .map((type) => (
              <Pill key={type.key} href={href({ type: type.key })} on={filters.type === type.key}>
                {type.name}
              </Pill>
            ))}
        </FilterGroup>
      ))}

      <FilterGroup title={t('filters.date')}>
        {filters.date ? (
          <Pill href={href({ busy: !filters.busy })} on={filters.busy}>
            {t('filters.showBusy')}
          </Pill>
        ) : (
          <p className="text-sm text-muted-foreground">{t('filters.noDate')}</p>
        )}
      </FilterGroup>

      <FilterGroup title={t('filters.rate')}>
        {(['hour', 'day'] as const).map((r) => (
          <Pill key={r} href={href({ rate: r, max: null })} on={filters.rate === r}>
            {t(`filters.${r}`)}
          </Pill>
        ))}
      </FilterGroup>

      <FilterGroup title={t('filters.maxPrice')}>
        <Pill href={href({ max: null })} on={filters.max === null}>
          {t('filters.any')}
        </Pill>
        {MAX_PRICE_OPTIONS[filters.rate].map((v) => (
          <Pill key={v} href={href({ max: v })} on={filters.max === v}>
            {t('filters.upTo', { price: dollars(v) })}
          </Pill>
        ))}
      </FilterGroup>

      {filters.kind !== 'service' && (
        <FilterGroup title={t('filters.capacity')}>
          <Pill href={href({ cap: null })} on={filters.cap === null}>
            {t('filters.any')}
          </Pill>
          {CAPACITY_OPTIONS.map((c) => (
            <Pill key={c} href={href({ cap: c })} on={filters.cap === c}>
              {t('filters.capacityAtLeast', { count: c })}
            </Pill>
          ))}
        </FilterGroup>
      )}

      <div className="flex gap-3 rounded-lg bg-protect/10 p-4 text-sm">
        <ShieldCheck className="size-5 shrink-0 text-protect" aria-hidden="true" />
        <div>
          <p className="font-semibold text-protect">{t('filters.verifiedTitle')}</p>
          <p className="mt-1 text-muted-foreground">{t('filters.verifiedBody')}</p>
        </div>
      </div>
    </div>
  );
}

function FilterGroup({ title, sub = false, children }: { title: string; sub?: boolean; children: ReactNode }) {
  return (
    <section className={sub ? '-mt-3' : undefined}>
      {sub ? <h4 className="mb-2 text-xs font-medium text-muted-foreground">{title}</h4> : <h3 className="mb-2 text-sm font-semibold">{title}</h3>}
      <div className="flex flex-wrap gap-2">{children}</div>
    </section>
  );
}

function Pill({ href, on, children }: { href: string; on: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={on ? 'true' : undefined}
      className={`inline-flex min-h-9 items-center rounded-full border px-3 text-sm ${on ? 'border-foreground bg-foreground text-background' : 'bg-background hover:bg-muted'}`}
    >
      {children}
    </Link>
  );
}
