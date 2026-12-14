'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import type { SlotState } from '@/lib/domain/calendar-view';
import { toggleSlot } from './actions';

interface Column {
  id: string;
  title: string;
  color: string;
}

// One day by half hours, one column per listing (prototype "Calendario"). With a single listing
// chosen, free half hours can be blocked and blocked ones freed by tapping them. The grid scrolls
// inside its own box; the page never scrolls sideways (CLAUDE.md).
export function DayGrid({
  columns,
  slots,
  initialStates,
  canToggle,
  nowIso,
}: {
  columns: Column[];
  slots: { label: string; start: string }[];
  initialStates: Record<string, SlotState[]>;
  canToggle: boolean;
  nowIso: string;
}) {
  const t = useTranslations('HostCalendar');
  const router = useRouter();
  const [states, setStates] = useState(initialStates);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function toggle(listingId: string, index: number) {
    const current = states[listingId]?.[index];
    if (current !== 'open' && current !== 'manual') return;
    const optimistic: SlotState = current === 'open' ? 'manual' : 'open';
    setError(null);
    setStates((prev) => ({ ...prev, [listingId]: prev[listingId]!.map((s, i) => (i === index ? optimistic : s)) }));
    startTransition(async () => {
      const result = await toggleSlot(listingId, slots[index]!.start);
      if (!result.ok) {
        setStates((prev) => ({ ...prev, [listingId]: prev[listingId]!.map((s, i) => (i === index ? current : s)) }));
        setError(t(`errors.${result.error}` as 'errors.generic'));
      }
      router.refresh(); // month marks
    });
  }

  return (
    <div className="grid gap-2">
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[320px] border-separate border-spacing-1 text-xs">
          <thead>
            <tr>
              <th scope="col" className="w-14 text-left font-medium text-muted-foreground">
                <span className="sr-only">{t('time')}</span>
              </th>
              {columns.map((c) => (
                <th key={c.id} scope="col" className="min-w-32 px-2 py-1 text-left font-semibold" style={{ borderBottom: `3px solid ${c.color}` }}>
                  <span className="line-clamp-2">{c.title}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {slots.map((slot, i) => {
              const past = slot.start < nowIso;
              return (
                <tr key={`${slot.start}`}>
                  <th scope="row" className="pr-1 text-left font-normal text-muted-foreground">
                    {slot.label}
                  </th>
                  {columns.map((c) => {
                    const state = states[c.id]?.[i] ?? 'closed';
                    const label = t('cellLabel', { time: slot.label, listing: c.title, state: t(`states.${state}`) });
                    if (state === 'booking') {
                      return (
                        <td key={c.id} className="rounded px-2 py-1 font-semibold text-white" style={{ background: c.color }} aria-label={label}>
                          {t('states.booking')}
                        </td>
                      );
                    }
                    if (canToggle && !past && (state === 'open' || state === 'manual')) {
                      return (
                        <td key={c.id} className="p-0">
                          <button
                            type="button"
                            onClick={() => toggle(c.id, i)}
                            disabled={pending}
                            aria-label={label}
                            aria-pressed={state === 'manual'}
                            className={cn(
                              'min-h-9 w-full rounded px-2 py-1 text-left',
                              state === 'manual' ? 'blocked-cell font-medium' : 'border border-dashed text-muted-foreground hover:bg-secondary',
                            )}
                          >
                            {state === 'manual' ? t('blockedAction') : t('freeAction')}
                          </button>
                        </td>
                      );
                    }
                    return (
                      <td
                        key={c.id}
                        aria-label={label}
                        className={cn(
                          'rounded px-2 py-1',
                          state === 'manual' && 'blocked-cell',
                          state === 'open' && 'border',
                          state === 'closed' && 'bg-muted/60',
                          past && 'opacity-50',
                        )}
                      >
                        {state === 'manual' ? t('states.manual') : ''}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
