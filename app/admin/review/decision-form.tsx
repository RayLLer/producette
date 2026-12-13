'use client';

import { useActionState, useId } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { decideListing, type DecisionResult } from './actions';

/** Approve or reject, with the reason (audit_log; when rejecting, the Host reads it). */
export function DecisionForm({ listingId, target = 'listing' }: { listingId: string; target?: 'listing' | 'revision' }) {
  const t = useTranslations('Admin.review');
  const id = useId();
  const [state, action] = useActionState<DecisionResult | null, FormData>(decideListing, null);

  if (state?.ok) {
    const done =
      target === 'revision'
        ? state.decision === 'approve'
          ? t('changesApproved')
          : t('changesRejected')
        : state.decision === 'approve'
          ? t('approved')
          : t('rejected');
    return (
      <p role="status" className="rounded-md bg-secondary p-4 text-sm font-medium text-secondary-foreground">
        {done}
        {state.founderNumber !== null && ` ${t('founderAssigned', { number: state.founderNumber })}`}
      </p>
    );
  }

  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="id" value={listingId} />
      <input type="hidden" name="target" value={target} />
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
        <Choice decision="approve" label={t('approve')} />
        <Choice decision="reject" label={t('reject')} secondary />
      </div>
      {state && !state.ok && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${state.error}` as 'errors.generic')}
        </p>
      )}
    </form>
  );
}

function Choice({ decision, label, secondary = false }: { decision: 'approve' | 'reject'; label: string; secondary?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      name="decision"
      value={decision}
      variant={secondary ? 'outline' : 'default'}
      disabled={pending}
      className="h-11 px-6"
    >
      {label}
    </Button>
  );
}
