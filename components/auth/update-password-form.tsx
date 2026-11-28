'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { authFormErrorKey } from '@/lib/domain/auth-errors';
import { FormError, PasswordField, SubmitButton } from './form-parts';

export function UpdatePasswordForm() {
  const t = useTranslations('Auth');
  const locale = useLocale();
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const { error } = await createClient().auth.updateUser({ password });
    if (error) {
      setError(t(`formErrors.${authFormErrorKey(error.code)}`));
      setPending(false);
      return;
    }
    router.push(`/auth/continue?next=${encodeURIComponent(`/${locale}`)}`);
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
      <PasswordField
        id="password"
        label={t('update.newPassword')}
        value={password}
        onChange={setPassword}
        autoComplete="new-password"
      />
      <FormError message={error} />
      <SubmitButton pending={pending} label={t('update.submit')} pendingLabel={t('update.submitting')} />
    </form>
  );
}
