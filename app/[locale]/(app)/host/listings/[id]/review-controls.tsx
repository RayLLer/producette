'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { MIN_PHOTOS } from '@/lib/domain/listings';
import { changeRevision, submitForReview, togglePause, type ReviewActionResult } from './review-actions';

/** "Enviar a revisión", with the ownership declaration for locations (alcance 69). */
export function SubmitForReview({ listingId, needsDeclaration }: { listingId: string; needsDeclaration: boolean }) {
  const t = useTranslations('HostListings.review');
  const [state, action] = useActionState<ReviewActionResult | null, FormData>(submitForReview, null);
  return (
    <form action={action} className="grid gap-3">
      <input type="hidden" name="id" value={listingId} />
      <p className="text-sm">{t('readyBody')}</p>
      {needsDeclaration && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="ownership" required className="mt-0.5 size-4" />
          <span>{t('ownership')}</span>
        </label>
      )}
      <Submit label={t('submit')} pendingLabel={t('submitting')} />
      <p role="status" aria-live="polite" className="text-sm">
        {state && !state.ok && <span className="text-destructive">{t(`errors.${state.error}` as 'errors.generic')}</span>}
      </p>
    </form>
  );
}

/** Pause / resume a published listing (no review). */
export function PauseToggle({ listingId, paused }: { listingId: string; paused: boolean }) {
  const t = useTranslations('HostListings.review');
  const [state, action] = useActionState<ReviewActionResult | null, FormData>(togglePause, null);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="id" value={listingId} />
      <input type="hidden" name="action" value={paused ? 'resume' : 'pause'} />
      <Submit label={paused ? t('resume') : t('pause')} pendingLabel={t('saving')} secondary />
      {state && !state.ok && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${state.error}` as 'errors.generic')}
        </p>
      )}
    </form>
  );
}

function Submit({ label, pendingLabel, secondary = false }: { label: string; pendingLabel: string; secondary?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={secondary ? 'outline' : 'default'} disabled={pending} className="h-11 justify-self-start px-6">
      {pending ? pendingLabel : label}
    </Button>
  );
}

/** Send the pending changes of a published listing, or discard them (N3 4b). */
export function RevisionControls({
  listingId,
  canSubmit,
  canDiscard = true,
  submitLabel,
}: {
  listingId: string;
  canSubmit: boolean;
  canDiscard?: boolean;
  /** A listing paused by the panel is "sent to review", even without changes (N5 3c). */
  submitLabel?: string;
}) {
  const t = useTranslations('HostListings.changes');
  const [state, action] = useActionState<ReviewActionResult | null, FormData>(changeRevision, null);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="id" value={listingId} />
      <div className="flex flex-wrap gap-2">
        {canSubmit && <Choice name="submit" label={submitLabel ?? t('submit')} />}
        {canDiscard && <Choice name="discard" label={t('discard')} secondary />}
      </div>
      {state && !state.ok && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${state.error}` as 'errors.generic', { min: MIN_PHOTOS })}
        </p>
      )}
    </form>
  );
}

function Choice({ name, label, secondary = false }: { name: 'submit' | 'discard'; label: string; secondary?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" name="action" value={name} variant={secondary ? 'outline' : 'default'} disabled={pending} className="h-11 px-5">
      {label}
    </Button>
  );
}
