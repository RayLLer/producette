import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { listClientRequests } from '@/lib/server/booking-requests';
import { RequestItem } from '@/components/requests/request-item';
import { CloseRequestButton } from '@/components/requests/close-request-button';
import { withdraw } from './actions';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<{ sent?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Requests.client' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// "Mis solicitudes" of the Client (N6 part 1): the open ones first, with the Host's deadline, and
// the button to withdraw them. After sending a request the page opens with ?sent=<id>.
export default async function ClientRequestsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const viewer = await requireOnboardedUser();
  const [t, tr, requests, { sent }] = await Promise.all([
    getTranslations('Requests.client'),
    getTranslations('Requests'),
    listClientRequests(viewer, locale as 'es' | 'en'),
    searchParams,
  ]);
  const justSent = sent ? requests.find((r) => r.id === sent) : undefined;

  return (
    <div className="grid gap-6">
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('intro')}</p>
      </header>

      {justSent && (
        <section role="status" className="grid gap-2 rounded-lg border bg-card p-5">
          <h2 className="font-semibold">{t('sent.title', { host: justSent.otherName ?? '' })}</h2>
          <p className="text-sm text-muted-foreground">{t('sent.body', { host: justSent.otherName ?? '' })}</p>
        </section>
      )}

      {requests.length === 0 ? (
        <div className="grid gap-3 rounded-lg border bg-card p-5 text-sm">
          <p>{t('empty')}</p>
          <Link href="/explore" className="font-medium underline underline-offset-4">
            {t('explore')}
          </Link>
        </div>
      ) : (
        <div className="grid gap-3">
          {requests.map((r) => (
            <RequestItem key={r.id} request={r} side="client" titleHref={`/listings/${r.listingId}`}>
              <div className="flex flex-wrap items-center gap-3">
                <Link href={`/account/messages/${r.conversationId}`} className="text-sm font-medium underline underline-offset-4">
                  {tr('openChat')}
                </Link>
                {r.canClose && <CloseRequestButton id={r.id} kind="withdraw" action={withdraw} />}
              </div>
            </RequestItem>
          ))}
        </div>
      )}
    </div>
  );
}
