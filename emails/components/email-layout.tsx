import type { ReactNode } from 'react';
import { Body, Container, Head, Hr, Html, Preview, Section, Text } from '@react-email/components';
import type { EmailLocale } from '@/lib/domain/email-rules';
import { emailTranslator } from '../i18n';

// Brand (docs/manual-marca.html): negro set text, humo background, coral only for the one
// main button (with black text). Geist with system fallbacks: most email clients ignore
// web fonts. The logo image arrives with the domain in Paso 9; until then, a wordmark.
export const brand = {
  ink: '#0D0F14',
  smoke: '#F4F4F5',
  coral: '#FF7E66',
  muted: '#5B5F6B',
  font: "Geist, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
};

export function EmailLayout({
  locale,
  preview,
  showNonProductionNotice,
  children,
}: {
  locale: EmailLocale;
  preview: string;
  showNonProductionNotice: boolean;
  children: ReactNode;
}) {
  const t = emailTranslator(locale);
  return (
    <Html lang={locale}>
      <Head />
      <Preview>{preview}</Preview>
      <Body style={{ backgroundColor: brand.smoke, fontFamily: brand.font, margin: 0, padding: '24px 0' }}>
        <Container style={{ backgroundColor: '#FFFFFF', borderRadius: 12, maxWidth: 560, padding: 32 }}>
          <Text style={{ color: brand.ink, fontSize: 22, fontWeight: 700, margin: 0 }}>Producette</Text>
          <Text style={{ color: brand.muted, fontSize: 13, marginTop: 4 }}>{t('layout.tagline')}</Text>
          <Hr style={{ borderColor: brand.smoke, margin: '20px 0' }} />
          <Section>{children}</Section>
          <Hr style={{ borderColor: brand.smoke, margin: '24px 0 12px' }} />
          {showNonProductionNotice && (
            <Text style={{ color: brand.muted, fontSize: 12, margin: '0 0 8px' }}>{t('layout.nonProduction')}</Text>
          )}
          <Text style={{ color: brand.muted, fontSize: 12, margin: 0 }}>{t('layout.footer')}</Text>
        </Container>
      </Body>
    </Html>
  );
}
