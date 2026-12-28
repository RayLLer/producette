'use client';

import { useId, useState, useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { SIGNATURE_NAME_MAX, signatureNameError } from '@/lib/domain/contracts';
import { signContractAction } from '@/app/[locale]/(app)/contracts/[id]/actions';

const field =
  'min-h-11 w-full rounded-md border bg-background px-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring tablet:text-sm';

/**
 * The Host's "Firmar y aceptar" (alcance 133): they type their full name and confirm they read
 * the contract. The coral button is this page's one call to action.
 */
export function SignContractForm({ contractId }: { contractId: string }) {
  const t = useTranslations('Contracts.sign');
  const te = useTranslations('Contracts.errors');
  const router = useRouter();
  const id = useId();
  const [name, setName] = useState('');
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const nameError = signatureNameError(name);
    if (nameError) return setError(nameError);
    if (!agree) return setError('agree');
    setError(null);
    startTransition(async () => {
      const failed = await signContractAction({ id: contractId, name, agree: true });
      if (failed) setError(failed);
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-4 rounded-lg border bg-card p-5" aria-labelledby={`${id}-title`}>
      <div className="grid gap-1">
        <h2 id={`${id}-title`} className="font-semibold">
          {t('title')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('hint')}</p>
      </div>
      <div className="grid gap-1.5">
        <label htmlFor={`${id}-name`} className="text-sm font-medium">
          {t('name')}
        </label>
        <input
          id={`${id}-name`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={SIGNATURE_NAME_MAX}
          autoComplete="name"
          aria-describedby={`${id}-name-hint`}
          aria-invalid={error === 'required' || error === 'fullName' || error === 'tooLong'}
          className={field}
          required
        />
        <p id={`${id}-name-hint`} className="text-xs text-muted-foreground">
          {t('nameHint')}
        </p>
      </div>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          checked={agree}
          onChange={(e) => setAgree(e.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-foreground"
          aria-invalid={error === 'agree'}
        />
        <span>{t('agree')}</span>
      </label>
      <button
        type="submit"
        disabled={pending}
        className={cn('min-h-11 rounded-md bg-primary px-5 font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60 tablet:justify-self-start')}
      >
        {pending ? t('signing') : t('submit')}
      </button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {te(error as 'generic')}
        </p>
      )}
    </form>
  );
}
