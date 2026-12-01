'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/client';
import { authFormErrorKey } from '@/lib/domain/auth-errors';
import { AuthDivider, GoogleSignInButton } from './google-sign-in-button';
import { EmailField, FormError, PasswordField, SubmitButton } from './form-parts';
import { SIGNUP_EMAIL_KEY } from './resend-confirmation';

export function SignUpForm({ referral = null }: { referral?: string | null }) {
  const t = useTranslations('Auth');
  const locale = useLocale();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (password !== repeat) {
      setError(t('signUp.mismatch'));
      return;
    }
    setPending(true);
    const { error } = await createClient().auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: `${window.location.origin}/auth/confirm?next=/${locale}`,
        // The page language: read by accounts.preferred_locale (trigger) and the Auth emails.
        // referral: the Host's link click (code.timestamp); the server checks it at onboarding.
        data: referral ? { locale, referral } : { locale },
      },
    });
    if (error) {
      setError(t(`formErrors.${authFormErrorKey(error.code)}`));
      setPending(false);
      return;
    }
    try {
      sessionStorage.setItem(SIGNUP_EMAIL_KEY, email);
    } catch {
      // storage unavailable: the resend form asks for the email
    }
    router.push(`/${locale}/sign-up/success`);
  }

  return (
    <>
      <GoogleSignInButton />
      <AuthDivider label={t('or')} />
      <form onSubmit={onSubmit} className="flex flex-col gap-6" noValidate>
        <EmailField value={email} onChange={setEmail} />
        <PasswordField id="password" label={t('password')} value={password} onChange={setPassword} autoComplete="new-password" />
        <PasswordField
          id="repeat-password"
          label={t('repeatPassword')}
          value={repeat}
          onChange={setRepeat}
          autoComplete="new-password"
        />
        <FormError message={error} />
        <SubmitButton pending={pending} label={t('signUp.submit')} pendingLabel={t('signUp.submitting')} />
      </form>
      <p className="text-center text-sm">
        {t('signUp.haveAccount')}{' '}
        <Link href="/login" className="underline underline-offset-4">
          {t('signUp.loginLink')}
        </Link>
      </p>
    </>
  );
}
