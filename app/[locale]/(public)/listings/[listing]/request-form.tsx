'use client';

import { useActionState, useEffect, useId, useMemo, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { MAX_PEOPLE, REQUEST_MAX_HOURS, requestStartOptions } from '@/lib/domain/booking-requests';
import { instantBookEligible } from '@/lib/domain/quotes';
import { feesAtRates } from '@/lib/domain/fees';
import { formatUsd } from '@/lib/format';
import { sendRequest, type RequestActionResult } from './actions';

const field =
  'h-11 w-full rounded-md border bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring tablet:text-sm';

/**
 * "Solicitar cotización" (N6 part 1; prototype "Ficha del espacio"), or "Reservar ahora" with
 * Reserva Inmediata from 10 days ahead (N7 7c): start, whole hours, people
 * and production type for the chosen day. The start times come from the free ranges of that day
 * that fit the hours and the 48 h notice; the server checks everything again.
 */
export function RequestForm(props: {
  listingId: string;
  segment: string;
  date: string;
  /** Free ranges that start on `date` (ISO instants). */
  ranges: { start: string; end: string }[];
  minHours: number | null;
  capacity: number | null;
  productionTypes: { key: string; name: string }[];
  hostName: string;
  /** Server time when the page was made, so every computer agrees on the 48 h. */
  now: string;
  /**
   * Reserva Inmediata is offered (N7 7c): from 10 days ahead the button books at once, at the
   * catalog price shown here (hours at the hourly rate plus cleaning, plus the Client's 5%). The
   * server decides and computes again; this is only the preview.
   */
  instant: { hourlyPriceCents: number; cleaningFeeCents: number | null; clientBps: number; fromDate: string } | null;
  initial: { start?: string; hours?: number; people?: number; type?: string };
}) {
  const t = useTranslations('PublicListing.request');
  const format = useFormatter();
  const id = useId();
  const minHours = props.minHours ?? 1;
  const [hours, setHours] = useState(clamp(props.initial.hours ?? minHours, minHours, REQUEST_MAX_HOURS));
  const options = useMemo(
    () =>
      requestStartOptions(
        props.ranges.map((r) => ({ start: new Date(r.start), end: new Date(r.end) })),
        hours,
        new Date(props.now),
      ).map((d) => d.toISOString()),
    [props.ranges, hours, props.now],
  );
  const [start, setStart] = useState(props.initial.start ?? '');
  const chosen = options.includes(start) ? start : (options[0] ?? '');
  const [state, action] = useActionState<RequestActionResult | null, FormData>(sendRequest, null);

  useEffect(() => {
    if (state && 'login' in state) window.location.assign(state.login);
  }, [state]);

  const time = (iso: string) => format.dateTime(new Date(iso), { hour: 'numeric', minute: '2-digit' });
  const locale = useLocale();
  const money = (cents: number) => formatUsd(cents, locale);
  const instant = props.instant;
  const isInstant = Boolean(instant && chosen && instantBookEligible({ start: new Date(chosen), now: new Date(props.now) }));
  const instantPrice = instant ? hours * instant.hourlyPriceCents + (instant.cleaningFeeCents ?? 0) : 0;
  const instantFees = instant ? feesAtRates(instantPrice, { clientBps: instant.clientBps, platformBps: 0 }) : null;

  return (
    <form action={action} className="grid gap-4 border-t pt-4" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} className="font-semibold">
        {isInstant ? t('instantTitle') : t('title')}
      </h3>
      <input type="hidden" name="id" value={props.listingId} />
      <input type="hidden" name="segment" value={props.segment} />
      <input type="hidden" name="date" value={props.date} />
      <input type="hidden" name="hours" value={hours} />

      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-start`}>{t('start')}</Label>
          <select id={`${id}-start`} name="start" value={chosen} onChange={(e) => setStart(e.target.value)} disabled={options.length === 0} className={field}>
            {options.map((o) => (
              <option key={o} value={o}>
                {time(o)}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <span id={`${id}-hours`} className="text-sm font-medium leading-none">
            {t('hours')}
          </span>
          <div role="group" aria-labelledby={`${id}-hours`} className="flex h-11 items-center justify-between rounded-md border">
            <button
              type="button"
              onClick={() => setHours((h) => Math.max(minHours, h - 1))}
              disabled={hours <= minHours}
              aria-label={t('fewerHours')}
              className="grid size-11 place-items-center rounded-l-md hover:bg-muted disabled:opacity-40"
            >
              <Minus className="size-4" aria-hidden="true" />
            </button>
            <output aria-live="polite" className="text-sm font-medium">
              {t('hoursValue', { count: hours })}
            </output>
            <button
              type="button"
              onClick={() => setHours((h) => Math.min(REQUEST_MAX_HOURS, h + 1))}
              disabled={hours >= REQUEST_MAX_HOURS}
              aria-label={t('moreHours')}
              className="grid size-11 place-items-center rounded-r-md hover:bg-muted disabled:opacity-40"
            >
              <Plus className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
      {options.length === 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          {t('noStart', { count: hours })}
        </p>
      )}

      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-people`}>{t('people')}</Label>
          <input
            id={`${id}-people`}
            name="people"
            type="number"
            inputMode="numeric"
            min={1}
            max={props.capacity ?? MAX_PEOPLE}
            defaultValue={props.initial.people ?? 1}
            required
            className={field}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${id}-type`}>{t('productionType')}</Label>
          <select id={`${id}-type`} name="type" defaultValue={props.initial.type ?? props.productionTypes[0]?.key} required className={field}>
            {props.productionTypes.map((p) => (
              <option key={p.key} value={p.key}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isInstant && instant && instantFees && (
        <dl className="grid gap-1.5 rounded-md bg-muted p-3 text-sm" aria-live="polite">
          <div className="flex justify-between gap-3">
            <dt>{t('instantHours', { count: hours, price: money(instant.hourlyPriceCents) })}</dt>
            <dd>{money(hours * instant.hourlyPriceCents)}</dd>
          </div>
          {instant.cleaningFeeCents ? (
            <div className="flex justify-between gap-3">
              <dt>{t('instantCleaning')}</dt>
              <dd>{money(instant.cleaningFeeCents)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between gap-3 text-muted-foreground">
            <dt>{t('instantProtection', { percent: instant.clientBps / 100 })}</dt>
            <dd>{money(instantFees.clientFeeInCents)}</dd>
          </div>
          <div className="flex justify-between gap-3 border-t pt-1.5 font-semibold">
            <dt>{t('instantTotal')}</dt>
            <dd>{money(instantFees.clientTotalInCents)}</dd>
          </div>
        </dl>
      )}

      <Submit
        disabled={options.length === 0}
        label={isInstant ? t('instantSubmit') : t('submit')}
        pendingLabel={isInstant ? t('instantSending') : t('sending')}
      />
      <p className="text-center text-xs text-muted-foreground">
        {isInstant ? t('instantNote', { host: props.hostName }) : t('note', { host: props.hostName })}
      </p>
      {instant && !isInstant && options.length > 0 && (
        <p className="text-center text-xs text-muted-foreground">{t('instantLater', { date: instant.fromDate, host: props.hostName })}</p>
      )}
      {state && 'error' in state && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${state.error}` as 'errors.generic', { max: props.capacity ?? MAX_PEOPLE, min: minHours })}
        </p>
      )}
    </form>
  );
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, Math.round(n)));
}

function Submit({ disabled, label, pendingLabel }: { disabled: boolean; label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={disabled || pending} className="h-12 w-full text-base">
      {pending ? pendingLabel : label}
    </Button>
  );
}
