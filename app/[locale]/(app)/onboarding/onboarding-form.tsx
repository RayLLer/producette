'use client';

import { useActionState } from 'react';
import { useFormStatus } from 'react-dom';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { submitOnboarding, type OnboardingResult } from './actions';

interface Props {
  defaultName: string;
  next: string;
  versions: { terms: string; privacy: string; adult: string };
}

export function OnboardingForm({ defaultName, next, versions }: Props) {
  const t = useTranslations('Onboarding');
  const [state, action] = useActionState<OnboardingResult | null, FormData>(submitOnboarding, null);
  const errors = state?.fieldErrors ?? {};

  const legalLink = (href: '/legal/terms' | '/legal/privacy') =>
    function LegalLink(chunks: React.ReactNode) {
      return (
        <Link href={href} target="_blank" rel="noopener" className="font-medium underline underline-offset-4">
          {chunks}
        </Link>
      );
    };

  return (
    <form action={action} className="flex flex-col gap-6" noValidate>
      <input type="hidden" name="next" value={next} />
      <input type="hidden" name="termsVersion" value={versions.terms} />
      <input type="hidden" name="privacyVersion" value={versions.privacy} />
      <input type="hidden" name="adultVersion" value={versions.adult} />

      <div className="grid gap-2">
        <Label htmlFor="displayName">{t('nameLabel')}</Label>
        <Input
          id="displayName"
          name="displayName"
          defaultValue={defaultName}
          autoComplete="name"
          maxLength={60}
          required
          aria-invalid={Boolean(errors.displayName)}
          aria-describedby={errors.displayName ? 'displayName-hint displayName-error' : 'displayName-hint'}
          className="h-11"
        />
        <p id="displayName-hint" className="text-sm text-muted-foreground">
          {t('nameHint')}
        </p>
        {errors.displayName && (
          <p id="displayName-error" className="text-sm text-destructive">
            {t(`errors.${errors.displayName}`)}
          </p>
        )}
      </div>

      <CheckboxField
        name="acceptLegal"
        error={errors.acceptLegal && t(`errors.${errors.acceptLegal}`)}
        label={t.rich('acceptLegal', { terms: legalLink('/legal/terms'), privacy: legalLink('/legal/privacy') })}
      />
      <CheckboxField name="adult" error={errors.adult && t(`errors.${errors.adult}`)} label={t('adult')} />

      {state?.formError && (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors.${state.formError}`)}
        </p>
      )}

      <SubmitButton label={t('submit')} pendingLabel={t('submitting')} />
    </form>
  );
}

function CheckboxField({ name, label, error }: { name: string; label: React.ReactNode; error?: string }) {
  return (
    <div className="grid gap-1">
      {/* The whole row is the touch target (44 px minimum). */}
      <label htmlFor={name} className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-sm leading-6">
        <Checkbox
          id={name}
          name={name}
          className="mt-1 size-5"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${name}-error` : undefined}
        />
        <span>{label}</span>
      </label>
      {error && (
        <p id={`${name}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function SubmitButton({ label, pendingLabel }: { label: string; pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className="h-11 w-full">
      {pending ? pendingLabel : label}
    </Button>
  );
}
