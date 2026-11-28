'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { authFormErrorKey } from '@/lib/domain/auth-errors';
import { EmailField, FormError, SubmitButton } from './form-parts';

// The email link comes from supabase/templates/recovery.html (token_hash → /auth/confirm →
// /auth/update-password, which redirects to this locale's page).
export function ForgotPasswordForm() {
  const t = useTranslations('Auth');
  const locale = useLocale();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const { error } = await createClient().auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/${locale}/update-password`,
    });
    setPending(false);
    if (error) {
      setError(t(`formErrors.${authFormErrorKey(error.code)}`));
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <div role="status" className="grid gap-2">
        <p className="font-medium">{t('forgot.sentTitle')}</p>
        <p className="text-sm text-muted-foreground">{t('forgot.sentBody')}</p>
        <Link href="/login" className="text-sm underline underline-offset-4">
          {t('forgot.backToLogin')}
        </Link>
      </div>
    );
  }

  return (
    <>
      <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
        <EmailField value={email} onChange={setEmail} />
        <FormError message={error} />
        <SubmitButton pending={pending} label={t('forgot.submit')} pendingLabel={t('forgot.submitting')} />
      </form>
      <Link href="/login" className="text-center text-sm underline underline-offset-4">
        {t('forgot.backToLogin')}
      </Link>
    </>
  );
}
