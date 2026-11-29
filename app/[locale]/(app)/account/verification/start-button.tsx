'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { startVerification, type StartVerificationResult } from './actions';

export function StartVerificationButton({ retry }: { retry: boolean }) {
  const t = useTranslations('Identity');
  const [state, action] = useActionState<StartVerificationResult, FormData>(startVerification, null);
  return (
    <form action={action} className="grid gap-2">
      <Submit label={retry ? t('retry') : t('start')} pendingLabel={t('starting')} />
      {state?.error && (
        <p role="alert" className="text-sm text-destructive">
          {t(state.error)}
        </p>
      )}
    </form>
  );
}

function Submit({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className="h-11 justify-self-start px-6">
      {pending ? pendingLabel : label}
    </Button>
  );
}
