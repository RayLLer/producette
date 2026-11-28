import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import { alternatesFor } from '@/lib/seo';
import { LEGAL_VERSIONS } from '@/lib/domain/onboarding';

// Provisional Términos and Privacidad pages (decision of 2026-11-28): the final texts are
// under legal review. When they arrive, replace the content (messages/*.json → Legal) and set
// the new version in lib/domain/onboarding.ts; everyone is asked to accept it again.
const DOCUMENTS = ['terms', 'privacy'] as const;
type LegalPage = (typeof DOCUMENTS)[number];

function isLegalPage(value: string): value is LegalPage {
  return (DOCUMENTS as readonly string[]).includes(value);
}

export function generateStaticParams() {
  return routing.locales.flatMap((locale) => DOCUMENTS.map((document) => ({ locale, document })));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; document: string }>;
}): Promise<Metadata> {
  const { locale, document } = await params;
  if (!isLegalPage(document)) return {};
  const t = await getTranslations({ locale, namespace: 'Legal' });
  return {
    title: t(`${document}.title`),
    alternates: alternatesFor(`/legal/${document}`, locale as 'es' | 'en'),
    // Not indexable while it is a placeholder.
    robots: { index: false, follow: true },
  };
}

export default async function LegalDocumentPage({
  params,
}: {
  params: Promise<{ locale: string; document: string }>;
}) {
  const { locale, document } = await params;
  if (!isLegalPage(document)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Legal');

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10 tablet:px-6">
      <h1 className="text-2xl font-semibold tablet:text-3xl">{t(`${document}.title`)}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{t('version', { version: LEGAL_VERSIONS[document] })}</p>
      <section className="mt-8 rounded-lg border bg-card p-6">
        <h2 className="text-lg font-medium">{t('inPreparation')}</h2>
        <p className="mt-2 leading-7 text-muted-foreground">{t('placeholder')}</p>
      </section>
    </main>
  );
}
