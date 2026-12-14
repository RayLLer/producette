'use client';

import { useId, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { MAX_BUFFER_MINUTES, MAX_RANGE_MINUTES, SLOT_MINUTES, validateWeeklyHours, type WeeklyRange } from '@/lib/domain/availability';

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7] as const;
const STARTS = Array.from({ length: (24 * 60) / SLOT_MINUTES }, (_, i) => i * SLOT_MINUTES);
const BUFFERS = Array.from({ length: MAX_BUFFER_MINUTES / SLOT_MINUTES + 1 }, (_, i) => i * SLOT_MINUTES);

// Weekly hours (Miami time, 30-minute steps; a range may end the next day) and the time
// between bookings (N4, decisions of 2026-12-13). It posts two hidden fields with the result;
// the server validates again.
export function ScheduleEditor({ initial, initialBuffer, error }: { initial: WeeklyRange[]; initialBuffer: number; error?: string }) {
  const t = useTranslations('HostListings.schedule');
  const locale = useLocale();
  const id = useId();
  const [ranges, setRanges] = useState<WeeklyRange[]>(initial);
  const [buffer, setBuffer] = useState(initialBuffer);
  const overlap = useMemo(() => validateWeeklyHours(ranges).includes('overlap'), [ranges]);

  const time = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-ES', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
    return (minute: number) => fmt.format(new Date(Date.UTC(2026, 0, 1) + (minute % (24 * 60)) * 60_000));
  }, [locale]);
  const duration = (m: number) =>
    m === 0 ? t('bufferNone') : m < 60 ? t('minutes', { minutes: m }) : m % 60 === 0 ? t('hours', { hours: m / 60 }) : t('hoursMinutes', { hours: Math.floor(m / 60), minutes: m % 60 });

  const update = (index: number, next: Partial<WeeklyRange>) =>
    setRanges((prev) => prev.map((r, i) => (i === index ? { ...r, ...next } : r)));
  const remove = (index: number) => setRanges((prev) => prev.filter((_, i) => i !== index));
  const add = (weekday: number) =>
    setRanges((prev) => [...prev, { weekday, startMinute: 9 * 60, durationMinutes: 8 * 60 }]);
  const copyToAll = (weekday: number) =>
    setRanges((prev) => {
      const day = prev.filter((r) => r.weekday === weekday);
      return WEEKDAYS.flatMap((w) => day.map((r) => ({ ...r, weekday: w })));
    });

  return (
    <div className="grid gap-4">
      <input type="hidden" name="weeklyHours" value={JSON.stringify(ranges)} />
      <input type="hidden" name="bufferMinutes" value={buffer} />
      <p className="text-xs text-muted-foreground">{t('hint')}</p>

      <ul className="grid gap-3">
        {WEEKDAYS.map((weekday) => {
          const day = ranges.map((r, i) => ({ r, i })).filter((x) => x.r.weekday === weekday);
          return (
            <li key={weekday} className="grid gap-2 rounded-md border p-3 tablet:grid-cols-[120px_1fr] tablet:items-start">
              <p className="pt-2 text-sm font-medium">{t(`weekdays.${weekday}`)}</p>
              <div className="grid gap-2">
                {day.length === 0 && <p className="text-sm text-muted-foreground">{t('closed')}</p>}
                {day.map(({ r, i }) => (
                  <div key={i} className="flex flex-wrap items-end gap-2">
                    <div className="grid gap-1">
                      <Label htmlFor={`${id}-${i}-from`} className="text-xs">
                        {t('from')}
                      </Label>
                      <select
                        id={`${id}-${i}-from`}
                        value={r.startMinute}
                        onChange={(e) => update(i, { startMinute: Number(e.target.value) })}
                        className="h-11 rounded-md border bg-background px-2 text-sm"
                      >
                        {STARTS.map((m) => (
                          <option key={m} value={m}>
                            {time(m)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid gap-1">
                      <Label htmlFor={`${id}-${i}-to`} className="text-xs">
                        {t('to')}
                      </Label>
                      <select
                        id={`${id}-${i}-to`}
                        value={r.startMinute + r.durationMinutes}
                        onChange={(e) => update(i, { durationMinutes: Number(e.target.value) - r.startMinute })}
                        className="h-11 rounded-md border bg-background px-2 text-sm"
                      >
                        {Array.from({ length: MAX_RANGE_MINUTES / SLOT_MINUTES }, (_, k) => r.startMinute + (k + 1) * SLOT_MINUTES).map((end) => (
                          <option key={end} value={end}>
                            {time(end)}
                            {end >= 24 * 60 ? ` ${t('nextDay')}` : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <Button type="button" variant="outline" size="icon" className="size-11" onClick={() => remove(i)} aria-label={t('remove', { day: t(`weekdays.${weekday}`) })}>
                      <X className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" className="h-11 px-3" onClick={() => add(weekday)}>
                    <Plus className="size-4" aria-hidden="true" />
                    {t('add', { day: t(`weekdays.${weekday}`) })}
                  </Button>
                  {day.length > 0 && (
                    <Button type="button" variant="ghost" className="h-11 px-3" onClick={() => copyToAll(weekday)}>
                      {t('copyToAll')}
                    </Button>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {(overlap || error) && (
        <p role="alert" className="text-sm text-destructive">
          {t('overlap')}
        </p>
      )}

      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-buffer`}>{t('buffer')}</Label>
        <select
          id={`${id}-buffer`}
          value={buffer}
          onChange={(e) => setBuffer(Number(e.target.value))}
          className="h-11 max-w-56 rounded-md border bg-background px-3 text-sm"
        >
          {BUFFERS.map((m) => (
            <option key={m} value={m}>
              {duration(m)}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">{t('bufferHint')}</p>
      </div>
    </div>
  );
}
