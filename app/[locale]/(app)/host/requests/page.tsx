import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { listHostRequests } from '@/lib/server/booking-requests';
import { RequestItem } from '@/components/requests/request-item';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Requests.host' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// "Solicitudes" in Host mode (N6 part 1; prototype "Panel del Host → Solicitudes"): the ones
// waiting for an answer first, by deadline; each one opens with the Client's profile.
export default async function HostRequestsPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const viewer = await requireOnboardedUser();
  const [t, requests] = await Promise.all([getTranslations('Requests.host'), listHostRequests(viewer, locale as 'es' | 'en')]);

  return (
    <div className="grid gap-6">
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('intro')}</p>
      </header>
      {requests.length === 0 ? (
        <p className="rounded-lg border bg-card p-5 text-sm">{t('empty')}</p>
      ) : (
        <div className="grid gap-3">
          {requests.map((r) => (
            <RequestItem key={r.id} request={r} side="host" titleHref={`/host/requests/${r.id}`}>
              <Link href={`/host/requests/${r.id}`} className="justify-self-start text-sm font-medium underline underline-offset-4">
                {t('open')}
              </Link>
            </RequestItem>
          ))}
        </div>
      )}
    </div>
  );
}
