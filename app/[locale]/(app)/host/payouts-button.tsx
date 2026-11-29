'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { setUpPayouts, type SetUpPayoutsResult } from './actions';

export function SetUpPayoutsButton({ secondary = false }: { secondary?: boolean }) {
  const t = useTranslations('HostPanel.payouts');
  const [state, action] = useActionState<SetUpPayoutsResult, FormData>(setUpPayouts, null);
  return (
    <form action={action} className="grid gap-2">
      <Submit label={t('start')} pendingLabel={t('starting')} secondary={secondary} />
      {state?.error && (
        <p role="alert" className="text-sm text-destructive">
          {t(state.error)}
        </p>
      )}
    </form>
  );
}

function Submit({ label, pendingLabel, secondary }: { label: string; pendingLabel: string; secondary: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      variant={secondary ? 'outline' : 'default'}
      disabled={pending}
      className="h-11 justify-self-start px-6">
      {pending ? pendingLabel : label}
    </Button>
  );
}
