'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { activateHost, type ActivateHostResult } from '@/app/[locale]/mode-actions';

export function ActivateHostButton() {
  const t = useTranslations('BecomeHost');
  const [state, action] = useActionState<ActivateHostResult, FormData>(activateHost, null);
  return (
    <form action={action} className="contents">
      <Submit label={t('activate')} pendingLabel={t('activating')} />
      <p id="activate-hint" className="w-full text-sm text-muted-foreground tablet:w-auto">
        {t('activateHint')}
      </p>
      {state?.error && (
        <p role="alert" className="w-full text-sm text-destructive">
          {t(state.error)}
        </p>
      )}
    </form>
  );
}

function Submit({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-describedby="activate-hint"
      className="inline-flex h-11 items-center rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground disabled:opacity-60"
    >
      {pending ? pendingLabel : label}
    </button>
  );
}
