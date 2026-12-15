'use client';

import { useActionState, useId } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { reviewBlocks, type ReviewResult } from './actions';

/**
 * "Marcar revisada": the note goes to audit_log. Stays mounted after the page reloads (the
 * blocks are then reviewed), so the confirmation is still shown.
 */
export function ReviewForm({ conversationId, canReview }: { conversationId: string; canReview: boolean }) {
  const t = useTranslations('Admin.blocked');
  const id = useId();
  const [state, action] = useActionState<ReviewResult | null, FormData>(reviewBlocks, null);

  if (state?.ok) {
    return (
      <p role="status" className="rounded-md bg-secondary p-4 text-sm font-medium text-secondary-foreground">
        {t('review.done')}
      </p>
    );
  }
  if (!canReview) return <p className="text-sm text-muted-foreground">{t('nothingToReview')}</p>;

  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="conversationId" value={conversationId} />
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-note`}>{t('review.note')}</Label>
        <textarea
          id={`${id}-note`}
          name="note"
          rows={4}
          maxLength={1000}
          className="rounded-md border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <p className="text-xs text-muted-foreground">{t('review.noteHint')}</p>
      </div>
      <Submit label={t('review.submit')} />
      {state && !state.ok && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${state.error}` as 'errors.generic')}
        </p>
      )}
    </form>
  );
}

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className="h-11 justify-self-start px-6">
      {label}
    </Button>
  );
}
