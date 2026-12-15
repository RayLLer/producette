'use client';

import { useActionState, useEffect } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { contactHost, type ContactActionResult } from './actions';

/** "Contactar al Host" next to the request form (N6 2a): opens the pair's conversation. */
export function ContactHost({ listingId, segment }: { listingId: string; segment: string }) {
  const t = useTranslations('PublicListing.contact');
  const [state, action] = useActionState<ContactActionResult | null, FormData>(contactHost, null);

  useEffect(() => {
    if (state && 'login' in state) window.location.assign(state.login);
  }, [state]);

  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="id" value={listingId} />
      <input type="hidden" name="segment" value={segment} />
      <Submit label={t('button')} working={t('working')} />
      {state && 'error' in state && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${state.error}` as 'errors.generic')}
        </p>
      )}
    </form>
  );
}

function Submit({ label, working }: { label: string; working: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="outline" disabled={pending} className="h-11 w-full">
      {pending ? working : label}
    </Button>
  );
}
