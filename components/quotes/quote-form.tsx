'use client';

import { useId, useMemo, useState, useTransition } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatUsd } from '@/lib/format';
import { calculateFees } from '@/lib/domain/fees';
import { centsToDollarsInput, dollarsToCents } from '@/lib/domain/listings';
import { QUOTE_VALIDITY_DAYS } from '@/lib/domain/deadlines';
import { SLOT_MINUTES } from '@/lib/domain/availability';
import { addDays, calendarDateIn } from '@/lib/domain/time-zone';
import {
  LINE_DESCRIPTION_MAX,
  MAX_QUOTE_LINES,
  QUOTE_CLAUSE_MAX,
  QUOTE_TITLE_MAX,
  catalogLines,
  dayLine,
  lineAmount,
  overtimeLine,
  quoteError,
  type LineKind,
  type QuoteLine,
} from '@/lib/domain/quotes';
import type { QuoteFormListing } from '@/lib/server/quotes';
import { sendQuoteAction } from '@/app/[locale]/(app)/host/quotes/actions';

/** A line while editing: the price is what the Host types, in dollars. */
interface DraftLine {
  key: string;
  kind: LineKind;
  description: string;
  quantity: string;
  unit: string;
}

const toDraft = (l: QuoteLine): DraftLine => ({
  key: crypto.randomUUID(),
  kind: l.kind,
  description: l.description,
  quantity: String(l.quantity),
  unit: l.unitCents ? centsToDollarsInput(l.unitCents) : '',
});

/** Null when a field can't be read yet (the totals then wait). */
function toLine(d: DraftLine): QuoteLine | null {
  const quantity = Number(d.quantity);
  const unitCents = dollarsToCents(d.unit);
  if (!Number.isInteger(quantity) || unitCents === null) return null;
  return { kind: d.kind, description: d.description, quantity, unitCents };
}

const HOURS = Array.from({ length: 24 }, (_, i) => i + 1);
const STARTS = Array.from({ length: (24 * 60) / SLOT_MINUTES }, (_, i) => i * SLOT_MINUTES);
const DAYS = Array.from({ length: QUOTE_VALIDITY_DAYS.max - QUOTE_VALIDITY_DAYS.min + 1 }, (_, i) => QUOTE_VALIDITY_DAYS.max - i);

/** Minute of the day (Miami) of an instant. */
function minuteIn(date: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return get('hour') * 60 + get('minute');
}

/**
 * The Host's quote (N7 part 7a; decisions of 2026-12-21): lines pre-filled from the listing's
 * catalog that the Host can edit, remove or add to (day rate, overtime, extras, discount), the
 * title, the optional extra clause and the validity. The totals preview uses lib/domain/fees.ts
 * with the Host's rate for this Client; the server computes them again on send.
 */
export function QuoteForm({
  conversationId,
  request,
  listings,
  rates,
  minDate,
  maxDate,
}: {
  conversationId: string;
  request: { id: string; listingId: string; startsAt: string; endsAt: string; people: number; productionType: string } | null;
  listings: QuoteFormListing[];
  rates: { clientBps: number; platformBps: number };
  minDate: string;
  maxDate: string;
}) {
  const t = useTranslations('Quotes');
  const format = useFormatter();
  const locale = useLocale();
  const router = useRouter();
  const id = useId();
  const requestHours = request ? Math.round((Date.parse(request.endsAt) - Date.parse(request.startsAt)) / 3_600_000) : null;

  const [listingId, setListingId] = useState(request?.listingId ?? listings[0]!.id);
  const listing = listings.find((l) => l.id === listingId) ?? listings[0]!;
  // minDate is the day of the earliest allowed start (48 h from now), usually past 9:00 that day:
  // the form opens on the next day so its defaults can be sent as they are.
  const defaultDate = addDays(minDate, 1) <= maxDate ? addDays(minDate, 1) : minDate;
  const [date, setDate] = useState(request ? calendarDateIn(new Date(request.startsAt)) : defaultDate);
  const [startMinute, setStartMinute] = useState(request ? minuteIn(new Date(request.startsAt)) : 9 * 60);
  const [hours, setHours] = useState(requestHours ?? 4);
  const [title, setTitle] = useState(listing.title);
  const [lines, setLines] = useState<DraftLine[]>(() => catalogLines(listing, requestHours ?? 4).map(toDraft));
  const [clause, setClause] = useState('');
  const [validityDays, setValidityDays] = useState<number>(QUOTE_VALIDITY_DAYS.default);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const money = (cents: number) => formatUsd(cents, locale);
  const parsed = useMemo(() => lines.map(toLine), [lines]);
  const complete = parsed.every((l): l is QuoteLine => l !== null);
  const total = complete ? parsed.reduce((sum, l) => sum + lineAmount(l), 0) : null;
  // Same function the server uses; the rates are this Host's with this Client.
  const fees =
    total !== null && total >= 0
      ? calculateFees({
          priceInCents: total,
          settings: { providerBps: rates.platformBps, clientBps: rates.clientBps, founderBps: rates.platformBps, referralBps: rates.platformBps },
          hostIsFounder: false,
          clientReferredByThisHost: false,
        })
      : null;

  function changeListing(next: string) {
    const l = listings.find((x) => x.id === next);
    if (!l) return;
    setListingId(next);
    setTitle(l.title);
    setLines(catalogLines(l, hours).map(toDraft));
  }

  function changeHours(next: number) {
    setHours(next);
    // The hours line follows the hours chosen.
    setLines((current) => current.map((d) => (d.kind === 'hours' ? { ...d, quantity: String(next) } : d)));
  }

  const update = (key: string, patch: Partial<DraftLine>) => setLines((current) => current.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  const remove = (key: string) => setLines((current) => current.filter((d) => d.key !== key));
  const add = (line: QuoteLine) => setLines((current) => (current.length >= MAX_QUOTE_LINES ? current : [...current, toDraft(line)]));
  const day = dayLine(listing);
  const overtime = overtimeLine(listing);
  const hasDay = lines.some((d) => d.kind === 'day');

  function switchToDayRate() {
    if (!day) return;
    setLines((current) => [toDraft(day), ...current.filter((d) => d.kind !== 'hours')]);
  }

  function submit() {
    setError(null);
    if (!complete) return setError('line');
    const invalid = quoteError({ title, lines: parsed as QuoteLine[], clause });
    if (invalid) return setError(invalid);
    startTransition(async () => {
      const result = await sendQuoteAction({
        conversationId,
        requestId: request?.id ?? null,
        listingId,
        date,
        startMinute,
        hours,
        title,
        lines: parsed as QuoteLine[],
        clause,
        validityDays,
      });
      if (!result.ok) return setError(result.error);
      router.push(`/host/messages/${result.conversationId}`);
    });
  }

  const field = 'min-h-11 w-full rounded-md border bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring tablet:text-sm';
  const label = 'text-sm font-medium';

  return (
    <form
      className="grid gap-6 desktop:grid-cols-[1fr_320px] desktop:items-start"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-6">
        <section aria-labelledby={`${id}-when`} className="grid gap-4 rounded-lg border bg-card p-5">
          <h2 id={`${id}-when`} className="font-semibold">
            {t('form.when')}
          </h2>
          {request ? (
            <div className="grid gap-1 text-sm">
              <p className="font-medium">{listing.title}</p>
              <p>
                {format.dateTime(new Date(request.startsAt), { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' })}
                {' · '}
                {t('form.hoursCount', { count: requestHours ?? 0 })}
              </p>
              <p className="text-muted-foreground">
                {t('form.fromRequest', { people: request.people, type: request.productionType })}
              </p>
            </div>
          ) : (
            <div className="grid gap-4 tablet:grid-cols-2">
              <div className="grid gap-1.5 tablet:col-span-2">
                <label htmlFor={`${id}-listing`} className={label}>
                  {t('form.listing')}
                </label>
                <select id={`${id}-listing`} value={listingId} onChange={(e) => changeListing(e.target.value)} className={field}>
                  {listings.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid gap-1.5">
                <label htmlFor={`${id}-date`} className={label}>
                  {t('form.date')}
                </label>
                <input id={`${id}-date`} type="date" min={minDate} max={maxDate} value={date} onChange={(e) => setDate(e.target.value)} className={field} required />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <label htmlFor={`${id}-start`} className={label}>
                    {t('form.start')}
                  </label>
                  <select id={`${id}-start`} value={startMinute} onChange={(e) => setStartMinute(Number(e.target.value))} className={field}>
                    {STARTS.map((m) => (
                      <option key={m} value={m}>
                        {format.dateTime(new Date(Date.UTC(2026, 0, 1, Math.floor(m / 60), m % 60)), { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-1.5">
                  <label htmlFor={`${id}-hours`} className={label}>
                    {t('form.hours')}
                  </label>
                  <select id={`${id}-hours`} value={hours} onChange={(e) => changeHours(Number(e.target.value))} className={field}>
                    {HOURS.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <p className="text-xs text-muted-foreground tablet:col-span-2">{t('form.whenHint')}</p>
            </div>
          )}
        </section>

        <section aria-labelledby={`${id}-lines`} className="grid gap-4 rounded-lg border bg-card p-5">
          <div className="grid gap-1">
            <h2 id={`${id}-lines`} className="font-semibold">
              {t('form.lines')}
            </h2>
            <p className="text-xs text-muted-foreground">{t('form.linesHint')}</p>
          </div>
          <ol className="grid gap-4">
            {lines.map((d, i) => {
              const amount = toLine(d);
              return (
                <li key={d.key} className="grid gap-2 border-b pb-4 last:border-b-0 last:pb-0">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">{t(`lineKinds.${d.kind}`)}</p>
                    <button
                      type="button"
                      onClick={() => remove(d.key)}
                      className="min-h-11 px-2 text-sm text-muted-foreground underline-offset-4 hover:underline"
                      aria-label={t('form.removeLine', { index: i + 1 })}
                    >
                      {t('form.remove')}
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 tablet:grid-cols-[1fr_88px_128px]">
                    <div className="col-span-2 grid gap-1 tablet:col-span-1">
                      <label htmlFor={`${id}-${d.key}-d`} className="text-xs text-muted-foreground">
                        {d.kind === 'extra' || d.kind === 'discount' ? t('form.description') : t('form.descriptionOptional')}
                      </label>
                      <input
                        id={`${id}-${d.key}-d`}
                        value={d.description}
                        maxLength={LINE_DESCRIPTION_MAX}
                        onChange={(e) => update(d.key, { description: e.target.value })}
                        className={field}
                      />
                    </div>
                    <div className="grid gap-1">
                      <label htmlFor={`${id}-${d.key}-q`} className="text-xs text-muted-foreground">
                        {t('form.quantity')}
                      </label>
                      <input
                        id={`${id}-${d.key}-q`}
                        inputMode="numeric"
                        value={d.quantity}
                        onChange={(e) => update(d.key, { quantity: e.target.value })}
                        className={field}
                      />
                    </div>
                    <div className="grid gap-1">
                      <label htmlFor={`${id}-${d.key}-u`} className="text-xs text-muted-foreground">
                        {t('form.unit')}
                      </label>
                      <input
                        id={`${id}-${d.key}-u`}
                        inputMode="decimal"
                        value={d.unit}
                        onChange={(e) => update(d.key, { unit: e.target.value })}
                        className={field}
                      />
                    </div>
                  </div>
                  <p className={cn('text-right text-sm', amount ? '' : 'text-muted-foreground')}>
                    {amount ? money(lineAmount(amount)) : t('form.lineIncomplete')}
                  </p>
                </li>
              );
            })}
          </ol>
          <div className="flex flex-wrap gap-2">
            {day && !hasDay && (
              <button type="button" onClick={switchToDayRate} className="min-h-11 rounded-md border px-3 text-sm font-medium hover:bg-secondary/40">
                {t('form.useDayRate', { price: money(day.unitCents) })}
              </button>
            )}
            {overtime && (
              <button type="button" onClick={() => add(overtime)} className="min-h-11 rounded-md border px-3 text-sm font-medium hover:bg-secondary/40">
                {t('form.addOvertime')}
              </button>
            )}
            <button
              type="button"
              onClick={() => add({ kind: 'extra', description: '', quantity: 1, unitCents: 0 })}
              className="min-h-11 rounded-md border px-3 text-sm font-medium hover:bg-secondary/40"
            >
              {t('form.addExtra')}
            </button>
            <button
              type="button"
              onClick={() => add({ kind: 'discount', description: '', quantity: 1, unitCents: 0 })}
              className="min-h-11 rounded-md border px-3 text-sm font-medium hover:bg-secondary/40"
            >
              {t('form.addDiscount')}
            </button>
          </div>
        </section>

        <section aria-labelledby={`${id}-details`} className="grid gap-4 rounded-lg border bg-card p-5">
          <h2 id={`${id}-details`} className="font-semibold">
            {t('form.details')}
          </h2>
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-title`} className={label}>
              {t('form.quoteTitle')}
            </label>
            <input id={`${id}-title`} value={title} maxLength={QUOTE_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} className={field} required />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-clause`} className={label}>
              {t('form.clause')}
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
              {t('form.clauseHint')}
            </p>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-validity`} className={label}>
              {t('form.validity')}
            </label>
            <select id={`${id}-validity`} value={validityDays} onChange={(e) => setValidityDays(Number(e.target.value))} className={cn(field, 'tablet:w-60')}>
              {DAYS.map((d) => (
                <option key={d} value={d}>
                  {t('form.validityDays', { count: d })}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">{t('form.validityHint')}</p>
          </div>
        </section>
      </div>

      <aside aria-labelledby={`${id}-totals`} className="grid gap-3 rounded-lg border bg-card p-5 desktop:sticky desktop:top-24">
        <h2 id={`${id}-totals`} className="font-semibold">
          {t('form.totals')}
        </h2>
        {fees ? (
          <dl className="grid gap-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt>{t('amounts.price')}</dt>
              <dd className="font-medium">{money(fees.priceInCents)}</dd>
            </div>
            <div className="flex justify-between gap-3 text-muted-foreground">
              <dt>{t('amounts.commission', { percent: fees.appliedPlatformBps / 100 })}</dt>
              <dd>−{money(fees.platformFeeInCents)}</dd>
            </div>
            <div className="flex justify-between gap-3 border-t pt-2 font-semibold">
              <dt>{t('amounts.net')}</dt>
              <dd>{money(fees.hostNetInCents)}</dd>
            </div>
            <p className="pt-1 text-xs text-muted-foreground">
              {t('form.clientSees', { total: money(fees.clientTotalInCents), percent: fees.appliedClientBps / 100 })}
            </p>
          </dl>
        ) : (
          <p className="text-sm text-muted-foreground">{t('form.totalsPending')}</p>
        )}
        <p className="text-xs text-muted-foreground">{t('form.noEdit')}</p>
        <Button type="submit" disabled={pending} className="h-11">
          {pending ? t('form.sending') : t('form.send')}
        </Button>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {t(`errors.${error}` as 'errors.generic', { min: money(100) })}
          </p>
        )}
      </aside>
    </form>
  );
}
