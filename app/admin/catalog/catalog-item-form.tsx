'use client';

import { useActionState, useId, type ReactNode } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { saveCatalogItem, type CatalogFormResult } from './actions';

export type CatalogFormTarget =
  | { target: 'type'; kind: 'location' | 'service' }
  | { target: 'feature'; group: 'amenity' | 'equipment'; appliesTo: 'location' | 'service' | 'both' }
  | { target: 'zone' }
  | { target: 'production' };

/** Create (no `item`) or edit form of one catalog item. */
export function CatalogItemForm({
  target,
  item,
}: {
  target: CatalogFormTarget;
  item?: {
    key: string;
    nameEs: string;
    nameEn: string;
    sortOrder: number;
    active: boolean;
    page?: { pageTitleEs: string | null; pageTitleEn: string | null; pageIntroEs: string | null; pageIntroEn: string | null };
  };
}) {
  const t = useTranslations('Admin.catalog');
  const id = useId();
  const [state, action] = useActionState<CatalogFormResult | null, FormData>(saveCatalogItem, null);
  const errors = state && !state.ok ? state.fieldErrors : undefined;
  const field = (name: string) => `${id}-${name}`;
  const errorText = (key: string | undefined) => (key ? t(`errors.${key}` as 'errors.generic') : undefined);

  return (
    <form action={action} className="grid gap-4 pb-4 pt-3" noValidate>
      {Object.entries(target).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <input type="hidden" name="mode" value={item ? 'update' : 'create'} />
      {item && <input type="hidden" name="key" value={item.key} />}

      <div className="grid gap-4 tablet:grid-cols-2">
        <Field id={field('nameEs')} label={t('form.nameEs')} error={errorText(errors?.nameEs)}>
          <Input id={field('nameEs')} name="nameEs" defaultValue={item?.nameEs} maxLength={60} required />
        </Field>
        <Field id={field('nameEn')} label={t('form.nameEn')} error={errorText(errors?.nameEn)}>
          <Input id={field('nameEn')} name="nameEn" defaultValue={item?.nameEn} maxLength={60} required />
        </Field>
        <Field id={field('sortOrder')} label={t('form.sortOrder')} hint={t('form.sortHint')} error={errorText(errors?.sortOrder)}>
          <Input id={field('sortOrder')} name="sortOrder" inputMode="numeric" defaultValue={item?.sortOrder ?? ''} />
        </Field>
        {item && (
          <label className="flex min-h-11 items-center gap-2 self-end text-sm font-medium">
            <input type="checkbox" name="active" defaultChecked={item.active} className="size-4" />
            {t('form.activeLabel')}
          </label>
        )}
      </div>
      {item?.page && (
        <fieldset className="grid gap-4 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">{t('form.pageLegend')}</legend>
          <p className="text-xs text-muted-foreground">{t('form.pageHint')}</p>
          <div className="grid gap-4 tablet:grid-cols-2">
            {(['Es', 'En'] as const).map((lang) => (
              <div key={lang} className="grid gap-4">
                <Field id={field(`pageTitle${lang}`)} label={t(`form.pageTitle${lang}`)} error={errorText(errors?.[`pageTitle${lang}`])}>
                  <Input
                    id={field(`pageTitle${lang}`)}
                    name={`pageTitle${lang}`}
                    defaultValue={item.page?.[`pageTitle${lang}`] ?? ''}
                    maxLength={80}
                  />
                </Field>
                <Field id={field(`pageIntro${lang}`)} label={t(`form.pageIntro${lang}`)} error={errorText(errors?.[`pageIntro${lang}`])}>
                  <textarea
                    id={field(`pageIntro${lang}`)}
                    name={`pageIntro${lang}`}
                    defaultValue={item.page?.[`pageIntro${lang}`] ?? ''}
                    maxLength={400}
                    rows={4}
                    className="rounded-md border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </Field>
              </div>
            ))}
          </div>
        </fieldset>
      )}
      <Field id={field('reason')} label={t('form.reason')} hint={t('form.reasonHint')} error={errorText(errors?.reason)}>
        <Input id={field('reason')} name="reason" maxLength={500} required />
      </Field>
      {!item && <p className="text-xs text-muted-foreground">{t('form.keyHint')}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <Submit label={item ? t('form.save') : t('form.create')} pendingLabel={t('form.saving')} />
        <p role="status" aria-live="polite" className="text-sm">
          {state?.ok && t('form.saved')}
          {state && !state.ok && state.formError && (
            <span className="text-destructive">{t(`errors.${state.formError}`, { key: state.key ?? '' })}</span>
          )}
        </p>
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function Submit({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="outline" disabled={pending} className="h-11 px-5">
      {pending ? pendingLabel : label}
    </Button>
  );
}
