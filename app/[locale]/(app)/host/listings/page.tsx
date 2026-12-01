import type { Metadata } from 'next';
import { getFormatter, getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { cn } from '@/lib/utils';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { getListingFormCatalog, listMyListings } from '@/lib/server/listings';
import type { ListingStatus } from '@/lib/domain/listings';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ tab?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'HostListings.meta' });
  return { title: t('list'), robots: { index: false, follow: false } };
}

const STATUS_STYLE: Record<ListingStatus, string> = {
  draft: 'bg-secondary text-secondary-foreground',
  in_review: 'bg-secondary text-secondary-foreground',
  published: 'bg-protect/10 text-protect',
  paused: 'bg-muted text-muted-foreground',
  rejected: 'bg-destructive/10 text-destructive',
};

// "Mis publicaciones" in Host mode, with Locaciones and Servicios tabs (alcance 414).
export default async function MyListingsPage({ params, searchParams }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { tab } = await searchParams;
  const kind = tab === 'service' ? 'service' : 'location';
  const viewer = await requireOnboardedUser();
  const [t, format, rows, catalog] = await Promise.all([
    getTranslations('HostListings'),
    getFormatter(),
    listMyListings(viewer.id),
    getListingFormCatalog(),
  ]);
  const typeName = new Map(catalog.types.map((x) => [x.key, locale === 'en' ? x.nameEn : x.nameEs]));
  const visible = rows.filter((r) => r.kind === kind);

  return (
    <div className="grid gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t('intro')}</p>
        </div>
        <Link
          href="/host/listings/new"
          className="inline-flex h-11 items-center rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground"
        >
          {t('newListing')}
        </Link>
      </header>

      <nav aria-label={t('tabs.label')} className="flex gap-1 border-b">
        {(['location', 'service'] as const).map((k) => (
          <Link
            key={k}
            href={k === 'location' ? '/host/listings' : '/host/listings?tab=service'}
            aria-current={k === kind ? 'page' : undefined}
            className={cn(
              '-mb-px inline-flex min-h-11 items-center border-b-2 px-4 text-sm font-medium',
              k === kind ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {t(`tabs.${k}`)} ({rows.filter((r) => r.kind === k).length})
          </Link>
        ))}
      </nav>

      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t(`empty.${kind}`)}</p>
      ) : (
        <ul className="grid gap-3">
          {visible.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border bg-card p-4">
              <div className="min-w-0 flex-1">
                {/* The title is shown in the language the Host wrote it (CLAUDE.md). */}
                <p className="truncate font-semibold">{row.title}</p>
                <p className="text-sm text-muted-foreground">
                  {typeName.get(row.typeKey) ?? row.typeKey} ·{' '}
                  {t('updated', { date: format.dateTime(new Date(row.updatedAt), { dateStyle: 'medium' }) })}
                </p>
              </div>
              <span className={cn('rounded-full px-2.5 py-1 text-xs font-medium', STATUS_STYLE[row.status])}>
                {t(`status.${row.status}`)}
              </span>
              <Link
                href={`/host/listings/${row.id}`}
                className="inline-flex h-11 items-center rounded-md border bg-card px-4 text-sm font-medium hover:bg-secondary"
              >
                {t('edit')}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
