'use client';

import { useActionState, useId } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { REPORT_DESCRIPTION_MAX, REPORT_DESCRIPTION_MIN } from '@/lib/domain/listing-reports';
import { sendReport, type ReportActionResult } from './actions';

/** What doesn't match, in the person's words (required, 10 to 1000 characters). */
export function ReportForm({ listingId, backHref }: { listingId: string; backHref: string }) {
  const t = useTranslations('ListingReport');
  const id = useId();
  const [state, action] = useActionState<ReportActionResult | null, FormData>(sendReport, null);

  if (state?.ok) {
    return (
      <div className="grid gap-3">
        <p role="status" className="rounded-md bg-secondary p-4 text-sm font-medium text-secondary-foreground">
          {t('sent')}
        </p>
        <Link href={backHref} className="text-sm underline underline-offset-4">
          {t('back')}
        </Link>
      </div>
    );
  }

  return (
    <form action={action} className="grid gap-4">
      <input type="hidden" name="id" value={listingId} />
      <div className="grid gap-1.5">
        <Label htmlFor={`${id}-description`}>{t('description')}</Label>
        <textarea
          id={`${id}-description`}
          name="description"
          rows={5}
          required
          minLength={REPORT_DESCRIPTION_MIN}
          maxLength={REPORT_DESCRIPTION_MAX}
          aria-describedby={`${id}-hint`}
          className="rounded-md border bg-background px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring tablet:text-sm"
        />
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {t('hint', { min: REPORT_DESCRIPTION_MIN, max: REPORT_DESCRIPTION_MAX })}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Submit label={t('submit')} pendingLabel={t('sending')} />
        <Link href={backHref} className="text-sm underline underline-offset-4">
          {t('cancel')}
        </Link>
      </div>
      {state && !state.ok && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${state.error}` as 'errors.generic', { min: REPORT_DESCRIPTION_MIN, max: REPORT_DESCRIPTION_MAX })}
        </p>
      )}
    </form>
  );
}

function Submit({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className="h-11 px-6">
      {pending ? pendingLabel : label}
    </Button>
  );
}
