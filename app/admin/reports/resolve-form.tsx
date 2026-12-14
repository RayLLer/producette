'use client';

import { useActionState, useId } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { resolveReports, type ResolveResult } from './actions';

/** Dismiss the open reports, or pause the listing; the reason goes to audit_log (and to the Host when pausing). */
export function ResolveForm({ listingId, canPause }: { listingId: string; canPause: boolean }) {
  const t = useTranslations('Admin.reports');
  const id = useId();
  const [state, action] = useActionState<ResolveResult | null, FormData>(resolveReports, null);

  if (state?.ok) {
    return (
      <p role="status" className="rounded-md bg-secondary p-4 text-sm font-medium text-secondary-foreground">
        {state.outcome === 'pause' ? t('paused') : t('dismissed')}
      </p>
    );
  }

  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="listingId" value={listingId} />
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-reason`}>{t('reason')}</Label>
        <textarea
          id={`${id}-reason`}
          name="reason"
          rows={4}
          maxLength={1000}
          className="rounded-md border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <p className="text-xs text-muted-foreground">{t('reasonHint')}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        {canPause && <Choice outcome="pause" label={t('pause')} />}
        <Choice outcome="dismiss" label={t('dismiss')} secondary />
      </div>
      {state && !state.ok && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${state.error}` as 'errors.generic')}
        </p>
      )}
    </form>
  );
}

function Choice({ outcome, label, secondary = false }: { outcome: 'dismiss' | 'pause'; label: string; secondary?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" name="outcome" value={outcome} variant={secondary ? 'outline' : 'default'} disabled={pending} className="h-11 px-6">
      {label}
    </Button>
  );
}
