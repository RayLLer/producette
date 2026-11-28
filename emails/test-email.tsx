import { Heading, Text } from '@react-email/components';
import type { EmailLocale } from '@/lib/domain/email-rules';
import { brand, EmailLayout } from './components/email-layout';
import { emailTranslator } from './i18n';

// Infrastructure check only (npm run email:test, dev and staging). Not a product email.
export function testEmail(locale: EmailLocale, options: { nonProduction: boolean }) {
  const t = emailTranslator(locale);
  return {
    subject: t('testEmail.subject'),
    react: (
      <EmailLayout locale={locale} preview={t('testEmail.heading')} showNonProductionNotice={options.nonProduction}>
        <Heading as="h1" style={{ color: brand.ink, fontSize: 20, margin: '0 0 12px' }}>
          {t('testEmail.heading')}
        </Heading>
        <Text style={{ color: brand.ink, fontSize: 15, lineHeight: '22px' }}>{t('testEmail.body')}</Text>
      </EmailLayout>
    ),
  };
}

// Preview with `npx react-email dev --dir emails` (optional dev tool, not installed).
export default function Preview() {
  return testEmail('es', { nonProduction: true }).react;
}
