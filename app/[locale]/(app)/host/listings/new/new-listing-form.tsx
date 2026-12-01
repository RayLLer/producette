'use client';

import { useActionState, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createListing, type ListingFormResult } from '../actions';

type Kind = 'location' | 'service';

export function NewListingForm({
  types,
  defaultKind,
  defaultLocale,
}: {
  types: { key: string; kind: Kind; name: string }[];
  defaultKind: Kind;
  defaultLocale: 'es' | 'en';
}) {
  const t = useTranslations('HostListings');
  const [kind, setKind] = useState<Kind>(defaultKind);
  const [state, action] = useActionState<ListingFormResult | null, FormData>(createListing, null);
  const errors = state && !state.ok ? state.fieldErrors : undefined;
  const err = (key?: string) => (key ? t(`errors.${key}` as 'errors.generic') : null);

  return (
    <form action={action} className="grid gap-6 rounded-lg border bg-card p-5" noValidate>
      <fieldset className="grid gap-3">
        <legend className="mb-2 font-semibold">{t('new.kind')}</legend>
        <div className="grid gap-3 tablet:grid-cols-2">
          {(['location', 'service'] as const).map((k) => (
            <label
              key={k}
              className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border p-4 has-[:checked]:border-foreground"
            >
              <input
                type="radio"
                name="kind"
                value={k}
                checked={kind === k}
                onChange={() => setKind(k)}
                className="mt-1 size-4"
              />
              <span>
                <span className="block font-medium">{k === 'location' ? t('new.kindLocation') : t('new.kindService')}</span>
                <span className="block text-sm text-muted-foreground">
                  {k === 'location' ? t('new.kindLocationHint') : t('new.kindServiceHint')}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-1.5">
        <Label htmlFor="typeKey">{t('new.type')}</Label>
        <select
          id="typeKey"
          name="typeKey"
          key={kind}
          defaultValue=""
          className="h-11 rounded-md border bg-background px-3 text-sm"
          aria-invalid={errors?.typeKey ? true : undefined}
        >
          <option value="" disabled>
            {t('new.typePlaceholder')}
          </option>
          {types
            .filter((x) => x.kind === kind)
            .map((x) => (
              <option key={x.key} value={x.key}>
                {x.name}
              </option>
            ))}
        </select>
        {errors?.typeKey && <p role="alert" className="text-xs text-destructive">{err('typeInvalid')}</p>}
      </div>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">{t('new.primaryLocale')}</legend>
        <div className="flex flex-wrap gap-4">
          {(['es', 'en'] as const).map((l) => (
            <label key={l} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="radio" name="primaryLocale" value={l} defaultChecked={l === defaultLocale} className="size-4" />
              {l === 'es' ? t('new.localeEs') : t('new.localeEn')}
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t('new.primaryLocaleHint')}</p>
      </fieldset>

      <div className="grid gap-1.5">
        <Label htmlFor="title">{t('new.titleLabel')}</Label>
        <Input id="title" name="title" maxLength={80} aria-invalid={errors?.title ? true : undefined} />
        {errors?.title && <p role="alert" className="text-xs text-destructive">{err(errors.title)}</p>}
      </div>

      {state && !state.ok && state.formError && (
        <p role="alert" className="text-sm text-destructive">
          {err(state.formError)}
        </p>
      )}
      <Submit label={t('new.create')} pendingLabel={t('new.creating')} />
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
