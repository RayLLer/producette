import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations, setRequestLocale } from 'next-intl/server';
import { EyeOff, MessageSquare } from 'lucide-react';
import { getPublicHostProfile } from '@/lib/server/host-profile';
import type { Locale } from '@/lib/domain/public-listing';
import { IdentityBadge } from '@/components/site/identity-badge';
import { ListingCard } from '@/components/explore/listing-card';

// Public profile of a Host (N5 part 3; alcance 416; prototype "Perfil del Host"). Reached from each
// listing; not for Google (decision of 2026-12-14): noindex and out of the sitemap. Public data
// only: "Marcos L.", never the email, phone, full name or account id.

type Props = { params: Promise<{ locale: string; profile: string }> };

const profileFor = cache((id: string, locale: Locale) => getPublicHostProfile(id, locale));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, profile: id } = await params;
  const t = await getTranslations({ locale, namespace: 'HostProfile' });
  const profile = await profileFor(id, locale as Locale);
  return {
    title: profile ? t('meta.title', { name: profile.name ?? t('unnamed') }) : undefined,
    robots: { index: false, follow: true },
  };
}

export default async function PublicHostProfilePage({ params }: Props) {
  const { locale, profile: id } = await params;
  setRequestLocale(locale);
  const profile = await profileFor(id, locale as Locale);
  if (!profile) notFound();

  const [t, format] = await Promise.all([getTranslations('HostProfile'), getFormatter()]);
  const name = profile.name ?? t('unnamed');
  const first = name.split(' ')[0]!;
  const since = format.dateTime(new Date(profile.since), { month: 'long', year: 'numeric' });
  const { history } = profile;
  const marks = history.cancellations6m + history.noShows6m;

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 tablet:px-6 desktop:py-10">
      <div className="grid gap-8 desktop:grid-cols-[minmax(0,1fr)_320px] desktop:items-start">
        <div className="grid min-w-0 gap-8">
          <section className="grid gap-4 rounded-lg border bg-card p-5">
            <div className="flex items-center gap-4">
              <span aria-hidden="true" className="grid size-18 shrink-0 place-items-center rounded-2xl bg-secondary text-2xl font-bold text-secondary-foreground">
                {profile.initials}
              </span>
              <div className="min-w-0">
                <h1 className="truncate text-3xl font-bold tracking-tight">{name}</h1>
                <p className="text-sm text-muted-foreground">{t('since', { date: since })}</p>
              </div>
            </div>
            <ul className="flex flex-wrap gap-2 text-sm">
              <li>
                <IdentityBadge verified />
              </li>
              <li className="rounded-full border px-2.5 py-1">
                {history.reviews.count > 0 && history.reviews.average !== null
                  ? t('badges.rating', { rating: format.number(history.reviews.average, { maximumFractionDigits: 1, minimumFractionDigits: 1 }), count: history.reviews.count })
                  : t('badges.noReviews')}
              </li>
              <li className="rounded-full border px-2.5 py-1">{t('badges.completed', { count: history.completedBookings })}</li>
              {profile.founderNumber !== null && <li className="rounded-full border px-2.5 py-1 font-medium">{t('badges.founder')}</li>}
            </ul>
            {profile.bio ? (
              <p className="whitespace-pre-line text-base leading-7">{profile.bio}</p>
            ) : (
              <p className="text-sm text-muted-foreground">{t('noBio', { name: first })}</p>
            )}
            {marks > 0 ? (
              <p className="rounded-md border border-primary p-3 text-sm">
                <b>{t('marks.title', { cancellations: history.cancellations6m, noShows: history.noShows6m })}</b>
                <span className="block text-muted-foreground">{t('marks.body')}</span>
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">{t('marks.none')}</p>
            )}
          </section>

          <section aria-labelledby="host-listings" className="grid gap-4">
            <h2 id="host-listings" className="text-xl font-semibold">
              {t('listings.title', { name: first })}
            </h2>
            {profile.listings.length > 0 ? (
              <ul className="grid gap-4 tablet:grid-cols-2 desktop:grid-cols-3">
                {profile.listings.map((card) => (
                  <li key={card.id} className="flex">
                    <ListingCard card={card} rate="hour" date={null} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-lg bg-muted p-6 text-sm text-muted-foreground">{t('listings.empty')}</p>
            )}
          </section>

          <section aria-labelledby="host-reviews" className="grid gap-3">
            <h2 id="host-reviews" className="text-xl font-semibold">
              {t('reviews.title')}
            </h2>
            <p className="rounded-lg bg-muted p-6 text-sm text-muted-foreground">{t('reviews.empty')}</p>
            <p className="text-xs text-muted-foreground">{t('reviews.note', { name: first })}</p>
          </section>
        </div>

        <aside className="grid gap-4">
          <section className="rounded-lg border bg-card p-5">
            <h2 className="font-semibold">{t('history.title')}</h2>
            <dl className="mt-3 grid grid-cols-2 gap-4 text-sm">
              <Fact label={t('history.completed')}>{history.completedBookings}</Fact>
              <Fact label={t('history.rating')}>
                {history.reviews.average !== null ? `★ ${format.number(history.reviews.average, { maximumFractionDigits: 1, minimumFractionDigits: 1 })}` : '—'}
              </Fact>
              <Fact label={t('history.cancellations')}>{history.cancellations6m}</Fact>
              <Fact label={t('history.since')}>{since}</Fact>
            </dl>
          </section>
          <Note icon={<EyeOff className="size-4" aria-hidden="true" />} title={t('hidden.title')} body={t('hidden.body')} />
          <Note icon={<MessageSquare className="size-4" aria-hidden="true" />} title={t('book.title')} body={t('book.body')} />
        </aside>
      </div>
    </main>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-base font-semibold">{children}</dd>
    </div>
  );
}

function Note({ icon, title, body }: { icon: ReactNode; title: string; body: string }) {
  return (
    <section className="flex gap-3 rounded-lg bg-muted p-4 text-sm">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <div>
        <h2 className="font-semibold">{title}</h2>
        <p className="mt-1 text-muted-foreground">{body}</p>
      </div>
    </section>
  );
}
