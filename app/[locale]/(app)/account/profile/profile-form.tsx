'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { BIO_MAX } from '@/lib/domain/profile';
import { saveProfile, type ProfileResult } from './actions';

interface Props {
  initial: { displayName: string; bio: string; locale: 'es' | 'en' };
  justSaved: boolean;
}

export function ProfileForm({ initial, justSaved }: Props) {
  const t = useTranslations('Account.profile');
  const tNav = useTranslations('Nav');
  const [state, action] = useActionState<ProfileResult | null, FormData>(saveProfile, null);
  const [bio, setBio] = useState(initial.bio);
  const errors = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  const saved = state?.ok || (justSaved && state === null);

  return (
    <form action={action} className="grid gap-6 rounded-lg border bg-card p-5" noValidate>
      <h2 className="font-semibold">{t('basics')}</h2>

      <div className="grid gap-2">
        <Label htmlFor="displayName">{t('name')}</Label>
        <Input
          id="displayName"
          name="displayName"
          defaultValue={initial.displayName}
          maxLength={60}
          autoComplete="name"
          required
          aria-invalid={Boolean(errors.displayName)}
          aria-describedby="displayName-hint"
          className="h-11"
        />
        <p id="displayName-hint" className="text-sm text-muted-foreground">
          {errors.displayName ? <span className="text-destructive">{t(`errors.${errors.displayName}`)}</span> : t('nameHint')}
        </p>
      </div>

      <div className="grid gap-2">
        <Label htmlFor="bio">{t('bio')}</Label>
        <textarea
          id="bio"
          name="bio"
          rows={5}
          maxLength={BIO_MAX}
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          aria-invalid={Boolean(errors.bio)}
          aria-describedby="bio-hint"
          className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-base shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring tablet:text-sm"
        />
        <p id="bio-hint" className="flex justify-between gap-4 text-sm text-muted-foreground">
          <span>{errors.bio ? <span className="text-destructive">{t(`errors.${errors.bio}`)}</span> : t('bioHint')}</span>
          <span aria-hidden="true">{t('bioCount', { count: [...bio].length })}</span>
        </p>
      </div>

      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium">{t('language')}</legend>
        <div className="flex flex-wrap gap-2">
          {(['es', 'en'] as const).map((l) => (
            <label key={l} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border px-4 text-sm has-[:checked]:border-foreground">
              <input type="radio" name="locale" value={l} defaultChecked={initial.locale === l} />
              {tNav(`languages.${l}`)}
            </label>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">{t('languageHint')}</p>
      </fieldset>

      <div className="flex flex-wrap items-center gap-4">
        <SaveButton label={t('save')} pendingLabel={t('saving')} />
        <p role="status" className="text-sm">
          {saved && t('saved')}
          {state && !state.ok && state.formError && <span className="text-destructive">{t(`errors.${state.formError}`)}</span>}
        </p>
      </div>
    </form>
  );
}

function SaveButton({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className="h-11">
      {pending ? pendingLabel : label}
    </Button>
  );
}
