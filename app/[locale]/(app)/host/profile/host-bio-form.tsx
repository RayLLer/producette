'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { BIO_MAX } from '@/lib/domain/profile';
import { saveHostBio, type HostProfileResult } from './actions';

export function HostBioForm({ initialBio }: { initialBio: string }) {
  const t = useTranslations('HostMyProfile');
  const [state, action] = useActionState<HostProfileResult | null, FormData>(saveHostBio, null);
  const [bio, setBio] = useState(initialBio);
  const bioError = state && !state.ok ? state.bioError : undefined;

  return (
    <form action={action} className="grid gap-4" noValidate>
      <div className="grid gap-2">
        <Label htmlFor="host-bio">{t('bio')}</Label>
        <textarea
          id="host-bio"
          name="bio"
          rows={6}
          maxLength={BIO_MAX}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          aria-invalid={Boolean(bioError)}
          aria-describedby="host-bio-hint"
          className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring tablet:text-sm"
        />
        <p id="host-bio-hint" className="flex justify-between gap-4 text-sm text-muted-foreground">
          <span>{bioError ? <span className="text-destructive">{t(`errors.${bioError}` as 'errors.generic')}</span> : t('bioHint')}</span>
          <span aria-hidden="true">{t('bioCount', { count: [...bio].length, max: BIO_MAX })}</span>
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Save label={t('save')} pendingLabel={t('saving')} />
        <p role="status" aria-live="polite" className="text-sm">
          {state?.ok && t('saved')}
          {state && !state.ok && state.formError && <span className="text-destructive">{t(`errors.${state.formError}`)}</span>}
        </p>
      </div>
    </form>
  );
}

function Save({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className="h-11 px-5">
      {pending ? pendingLabel : label}
    </Button>
  );
}
