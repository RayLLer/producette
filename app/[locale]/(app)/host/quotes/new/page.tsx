import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { z } from 'zod';
import { Link } from '@/i18n/navigation';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { quoteFormContext } from '@/lib/server/quotes';
import { calendarDateIn } from '@/lib/domain/time-zone';
import { earliestRequestStart, latestRequestDate } from '@/lib/domain/booking-requests';
import { QuoteForm } from '@/components/quotes/quote-form';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ request?: string; conversation?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Quotes.form' });
  return { title: t('metaTitle'), robots: { index: false, follow: false } };
}

// The Host writes a quote (N7 part 7a): answering a request (listing and hours fixed) or from the
// chat's "Enviar cotización" (the Host picks the listing, the date and the hours). Decisions of
// 2026-12-21. The server checks everything again on send.
export default async function NewQuotePage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const query = await searchParams;
  const requestId = z.uuid().safeParse(query.request);
  const conversationId = z.uuid().safeParse(query.conversation);
  if (!requestId.success && !conversationId.success) notFound();
  const viewer = await requireOnboardedUser();
  const context = await quoteFormContext(
    viewer,
    requestId.success ? { requestId: requestId.data } : { conversationId: conversationId.data! },
    locale as 'es' | 'en',
  );
  if (!context) notFound();
  const t = await getTranslations('Quotes.form');
  const now = new Date();

  return (
    <div className="grid gap-6">
      <Link href={`/host/messages/${context.conversationId}`} className="text-sm underline-offset-4 hover:underline">
        {t('back')}
      </Link>
      <div className="grid gap-1">
        <h1 className="text-2xl font-bold tablet:text-3xl">{context.clientName ? t('title', { name: context.clientName }) : t('titleUnnamed')}</h1>
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
      </div>

      {context.readiness !== 'ok' ? (
        <div role="status" className="grid gap-3 rounded-lg border border-primary/40 bg-primary/10 p-5 text-sm">
          <p className="font-semibold">{t(`readiness.${context.readiness}.title`)}</p>
          <p>{t(`readiness.${context.readiness}.body`)}</p>
          <Link
            href={context.readiness === 'notVerified' ? '/account/verification' : '/host/payouts'}
            className="inline-flex min-h-11 w-fit items-center rounded-md border bg-card px-4 font-medium hover:bg-secondary/40"
          >
            {t(`readiness.${context.readiness}.action`)}
          </Link>
        </div>
      ) : context.listings.length === 0 ? (
        <p role="status" className="rounded-lg border bg-card p-5 text-sm">
          {t('noListings')}
        </p>
      ) : (
        <QuoteForm
          conversationId={context.conversationId}
          request={
            context.request
              ? { ...context.request, startsAt: context.request.startsAt.toISOString(), endsAt: context.request.endsAt.toISOString() }
              : null
          }
          listings={context.listings}
          rates={context.rates}
          minDate={calendarDateIn(earliestRequestStart(now))}
          maxDate={latestRequestDate(calendarDateIn(now))}
        />
      )}
    </div>
  );
}
