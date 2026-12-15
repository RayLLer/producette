'use client';

import { useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';

/**
 * Decline (Host) or withdraw (Client) a request, asking once more before doing it. `action` is a
 * Server Action that returns an error key of Requests.errors, or null.
 */
export function CloseRequestButton({ id, kind, action }: { id: string; kind: 'decline' | 'withdraw'; action: (id: string) => Promise<string | null> }) {
  const t = useTranslations('Requests');
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!asking) {
    return (
      <div>
        <Button type="button" variant="outline" className="h-11" onClick={() => setAsking(true)}>
          {t(`${kind}.button`)}
        </Button>
      </div>
    );
  }
  return (
    <div className="grid gap-2 rounded-md border p-3">
      <p className="text-sm">{t(`${kind}.confirm`)}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          className="h-11"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const result = await action(id);
              setError(result);
              if (!result) setAsking(false);
            })
          }
        >
          {pending ? t('working') : t(`${kind}.yes`)}
        </Button>
        <Button type="button" variant="outline" className="h-11" disabled={pending} onClick={() => setAsking(false)}>
          {t('keep')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${error}` as 'errors.generic')}
        </p>
      )}
    </div>
  );
}
