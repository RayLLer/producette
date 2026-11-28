import { createTranslator } from 'next-intl';
import es from '@/messages/es.json';
import en from '@/messages/en.json';
import type { EmailLocale } from '@/lib/domain/email-rules';

// Emails are rendered outside a request, so they read messages/*.json directly.
// The language is always the recipient's (accounts.preferred_locale).
export function emailTranslator(locale: EmailLocale) {
  return createTranslator({ locale, messages: locale === 'en' ? en : es, namespace: 'Emails' });
}
