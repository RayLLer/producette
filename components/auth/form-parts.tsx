'use client';

import { useTranslations } from 'next-intl';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { Button } from '@/components/ui/button';

export function EmailField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useTranslations('Auth');
  return (
    <div className="grid gap-2">
      <Label htmlFor="email">{t('email')}</Label>
      <Input
        id="email"
        type="email"
        autoComplete="email"
        placeholder={t('emailPlaceholder')}
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-11"
      />
    </div>
  );
}

export function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  extra,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: 'current-password' | 'new-password';
  extra?: React.ReactNode;
}) {
  const t = useTranslations('Auth');
  return (
    <div className="grid gap-2">
      <div className="flex items-center">
        <Label htmlFor={id}>{label}</Label>
        {extra && <span className="ml-auto">{extra}</span>}
      </div>
      <PasswordInput
        id={id}
        showLabel={t('showPassword')}
        hideLabel={t('hidePassword')}
        autoComplete={autoComplete}
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-11"
      />
    </div>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {message}
    </p>
  );
}

export function SubmitButton({ pending, label, pendingLabel }: { pending: boolean; label: string; pendingLabel: string }) {
  return (
    <Button type="submit" className="h-11 w-full" disabled={pending}>
      {pending ? pendingLabel : label}
    </Button>
  );
}

/** `next` from the current URL (validated again on the server), or the home page of the locale. */
export function nextFromUrl(locale: string): string {
  return new URLSearchParams(window.location.search).get('next') ?? `/${locale}`;
}
