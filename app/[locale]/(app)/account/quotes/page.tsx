import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { listMyQuotes } from '@/lib/server/quotes';
import { parseQuoteFilter, QuoteList } from '@/components/quotes/quote-list';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ f?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Quotes.list.client' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// "Mis cotizaciones" of the Client (N7 7c; alcance 114): one row per negotiation, filters by
// status and favorites. The answers (accept, counter-offer, reject) live on the card in the chat.
export default async function ClientQuotesPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const viewer = await requireOnboardedUser();
  const [t, items, { f }] = await Promise.all([getTranslations('Quotes.list.client'), listMyQuotes(viewer, 'client'), searchParams]);

  return (
    <div className="grid gap-6">
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('intro')}</p>
      </header>
      <QuoteList items={items} side="client" filter={parseQuoteFilter(f, 'client')} basePath="/account/quotes" />
    </div>
  );
}
