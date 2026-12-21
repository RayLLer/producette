import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations, setRequestLocale } from 'next-intl/server';
import { z } from 'zod';
import { Link } from '@/i18n/navigation';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { getHostRequest } from '@/lib/server/booking-requests';
import { RequestItem } from '@/components/requests/request-item';
import { CloseRequestButton } from '@/components/requests/close-request-button';
import { IdentityBadge } from '@/components/site/identity-badge';
import { decline } from '../actions';

type Props = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Requests.host' });
  return { title: t('detailTitle'), robots: { index: false, follow: false } };
}

// One request for its Host (N6 part 1): what was asked, the deadline, and the Client's profile
// (alcance 106). The Host answers in the chat (a message counts as a response) or declines; quotes arrive in N7.
export default async function HostRequestPage({ params }: Props) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) notFound();
  const viewer = await requireOnboardedUser();
  const data = await getHostRequest(viewer, parsed.data, locale as 'es' | 'en');
  if (!data) notFound();
  const { request, client } = data;
  const [t, tr, format] = await Promise.all([getTranslations('Requests.host'), getTranslations('Requests'), getFormatter()]);

  return (
    <div className="grid gap-6">
      <Link href="/host/requests" className="text-sm underline-offset-4 hover:underline">
        {t('back')}
      </Link>
      <h1 className="text-2xl font-bold tablet:text-3xl">{t('detailTitle')}</h1>

      <div className="grid gap-6 desktop:grid-cols-[1fr_280px] desktop:items-start">
        <RequestItem request={request} side="host" titleHref={`/listings/${request.listingId}`}>
          {request.canClose && <p className="border-t pt-3 text-sm text-muted-foreground">{t('respondHint')}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={`/host/messages/${request.conversationId}`}
              className="inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium hover:bg-secondary/40"
            >
              {tr('openChat')}
            </Link>
            {request.canClose && (
              <Link
                href={`/host/quotes/new?request=${request.id}`}
                className="inline-flex min-h-11 items-center rounded-md border px-4 text-sm font-medium hover:bg-secondary/40"
              >
                {tr('quote')}
              </Link>
            )}
            {request.canClose && <CloseRequestButton id={request.id} kind="decline" action={decline} />}
          </div>
        </RequestItem>

        <section aria-labelledby="client-title" className="grid gap-3 rounded-lg border bg-card p-5">
          <h2 id="client-title" className="font-semibold">
            {t('client.title')}
          </h2>
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="grid size-12 shrink-0 place-items-center rounded-full bg-secondary font-semibold text-secondary-foreground">
              {client.initials}
            </span>
            <div className="min-w-0">
              <p className="font-medium">{client.name ?? t('client.unnamed')}</p>
              <p className="text-xs text-muted-foreground">
                {t('client.since', { date: format.dateTime(client.memberSince, { month: 'long', year: 'numeric' }) })}
              </p>
            </div>
          </div>
          <IdentityBadge verified={client.identityVerified} />
          {/* The Client's own words, in their language (CLAUDE.md: no translation). */}
          {client.bio ? <p className="whitespace-pre-line text-sm">{client.bio}</p> : <p className="text-sm text-muted-foreground">{t('client.noBio')}</p>}
        </section>
      </div>
    </div>
  );
}
