import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { alternatesFor } from '@/lib/seo';
import { CONTRACT_TEMPLATE_VERSION, CONTRACT_TEXT, fillTemplate } from '@/lib/domain/contract-template';

// The contract template (N8 8a): what every booking contract says, read by a Host before turning
// on Reserva Inmediata (they sign each instant contract in advance) and by anyone who wants to
// know. The legal text comes from lib/domain/contract-template.ts, the same one the PDF uses, in
// the page's language; only this page's own labels live in messages.
type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Contracts.template' });
  return {
    title: t('metaTitle'),
    alternates: alternatesFor('/legal/contract', locale as 'es' | 'en'),
    // Not indexable while it is a draft.
    robots: { index: false, follow: true },
  };
}

export default async function ContractTemplatePage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('Contracts.template');
  const text = CONTRACT_TEXT[locale === 'en' ? 'en' : 'es'];

  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10 tablet:px-6">
      <h1 className="text-2xl font-semibold tablet:text-3xl">{text.title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{t('version', { version: CONTRACT_TEMPLATE_VERSION })}</p>
      <p className="mt-4 rounded-md bg-muted p-3 text-sm">{text.draftNotice}</p>
      <p className="mt-6 leading-7">{t('intro')}</p>

      <article className="mt-8 grid gap-6 rounded-lg border bg-card p-6 leading-7">
        <p className="font-medium">{fillTemplate(text.header, { client: text.clientLabel, host: text.hostLabel })}</p>
        <p className="text-sm text-muted-foreground">{text.facilitatorNote}</p>
        <section className="grid gap-2">
          <h2 className="text-lg font-semibold">{text.bookingTitle}</h2>
          <p>{t('bookingData')}</p>
          <p className="text-sm text-muted-foreground">{text.addressNote}</p>
        </section>
        <section className="grid gap-2">
          <h2 className="text-lg font-semibold">{text.priceTitle}</h2>
          <p>{text.paymentClause}</p>
        </section>
        <section className="grid gap-2">
          <h2 className="text-lg font-semibold">{text.clausesTitle}</h2>
          <ol className="grid list-decimal gap-2 pl-5">
            {text.clauses.map((clause) => (
              <li key={clause}>{clause}</li>
            ))}
          </ol>
          <p className="text-sm text-muted-foreground">{t('extraClause')}</p>
          <p className="text-sm text-muted-foreground">{text.languageClause}</p>
        </section>
        <section className="grid gap-2">
          <h2 className="text-lg font-semibold">{text.signaturesTitle}</h2>
          <p>{text.signaturesText}</p>
          <p className="text-sm text-muted-foreground">{t('instantNote')}</p>
        </section>
      </article>
    </main>
  );
}
