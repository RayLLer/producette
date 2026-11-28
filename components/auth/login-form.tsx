'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { authFormErrorKey } from '@/lib/domain/auth-errors';
import { AuthDivider, GoogleSignInButton } from './google-sign-in-button';
import { EmailField, FormError, nextFromUrl, PasswordField, SubmitButton } from './form-parts';

export function LoginForm() {
  const t = useTranslations('Auth');
  const locale = useLocale();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const { error } = await createClient().auth.signInWithPassword({ email, password });
    if (error) {
      setError(t(`formErrors.${authFormErrorKey(error.code)}`));
      setPending(false);
      return;
    }
    // Same final step as email confirmation and Google: Stripe customer + onboarding.
    router.push(`/auth/continue?next=${encodeURIComponent(nextFromUrl(locale))}`);
  }

  return (
    <>
      <GoogleSignInButton />
      <AuthDivider label={t('or')} />
      <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
        <EmailField value={email} onChange={setEmail} />
        <PasswordField
          id="password"
          label={t('password')}
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
          extra={
            <Link href="/forgot-password" className="text-sm underline-offset-4 hover:underline">
              {t('login.forgot')}
            </Link>
          }
        />
        <FormError message={error} />
        <SubmitButton pending={pending} label={t('login.submit')} pendingLabel={t('login.submitting')} />
      </form>
      <p className="text-center text-sm">
        {t('login.noAccount')}{' '}
        <Link href="/sign-up" className="underline underline-offset-4">
          {t('login.signUpLink')}
        </Link>
      </p>
    </>
  );
}
