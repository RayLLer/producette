import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { requireRole } from '@/lib/server/auth';
import { getReportedListing } from '@/lib/server/listing-reports';
import { listListingPhotos } from '@/lib/server/photos';
import { ResolveForm } from '../resolve-form';

export const metadata: Metadata = { title: 'Reporte · Panel · Producette' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A reported listing: its photos as clients see them and every report, open ones first. Admin
// and soporte dismiss the open reports or pause the listing (N5 3c, decisions of 2026-12-14).
export default async function ReportedListingPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireRole(['admin', 'soporte', 'finanzas']);
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [listing, t, format] = await Promise.all([getReportedListing(id), getTranslations('Admin.reports'), getFormatter()]);
  if (!listing) notFound();
  const photos = (await listListingPhotos(id)).filter((p) => p.approved);
  const open = listing.reports.filter((r) => r.status === 'open');
  const canDecide = viewer.role === 'admin' || viewer.role === 'soporte';
  const lastResolved = listing.reports
    .filter((r) => r.resolvedAt)
    .sort((a, b) => (a.resolvedAt! < b.resolvedAt! ? 1 : -1))[0];
  const lastOutcome = open.length === 0 ? lastResolved?.status : undefined;
  const date = (d: string) => format.dateTime(new Date(d), { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="grid gap-6">
      <Link href="/admin/reports" className="text-sm underline-offset-4 hover:underline">
        {t('back')}
      </Link>
      <header>
        <p className="text-sm text-muted-foreground">
          {listing.hostName ?? t('noName')} · {t(`listingStatus.${listing.panelPausedAt ? 'panelPaused' : listing.status}`)}
        </p>
        <h1 className="text-2xl font-bold tablet:text-3xl">{listing.title}</h1>
        <Link href={`/admin/review/${listing.id}`} className="text-sm underline underline-offset-4">
          {t('seeListing')}
        </Link>
        {listing.panelPauseReason && <p className="mt-2 text-sm">{t('panelPauseReason', { reason: listing.panelPauseReason })}</p>}
      </header>

      <div className="grid gap-6 desktop:grid-cols-[1fr_320px] desktop:items-start">
        <div className="grid min-w-0 gap-6">
          <section aria-labelledby="reports-title" className="grid gap-3 rounded-lg border bg-card p-5">
            <h2 id="reports-title" className="font-semibold">
              {t('reportsTitle', { count: listing.reports.length })}
            </h2>
            <ul className="grid gap-3">
              {listing.reports.map((r) => (
                <li key={r.id} className="grid gap-1 rounded-md border p-3 text-sm">
                  <p className="text-xs text-muted-foreground">
                    {r.reporterName ?? t('noName')} · {date(r.createdAt)} · {t(`reportStatus.${r.status}`)}
                  </p>
                  {/* What the person wrote, as they wrote it. */}
                  <p className="whitespace-pre-line">{r.description}</p>
                  {r.resolutionReason && (
                    <p className="text-muted-foreground">
                      {t('resolution', { reason: r.resolutionReason, date: r.resolvedAt ? date(r.resolvedAt) : '' })}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="photos-title" className="grid gap-3 rounded-lg border bg-card p-5">
            <h2 id="photos-title" className="font-semibold">
              {t('photosTitle', { count: photos.length })}
            </h2>
            <ul className="grid grid-cols-2 gap-3 tablet:grid-cols-3">
              {photos.map((p, i) => (
                <li key={p.id}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={p.src[400]}
                    srcSet={`${p.src[400]} 400w, ${p.src[800]} 800w`}
                    sizes="(min-width: 600px) 33vw, 50vw"
                    alt={t('photoAlt', { n: i + 1 })}
                    width={p.width}
                    height={p.height}
                    loading="lazy"
                    className="aspect-[4/3] h-auto w-full rounded-md border object-cover"
                  />
                </li>
              ))}
            </ul>
          </section>
        </div>

        <aside className="grid gap-4 rounded-lg border bg-card p-5 desktop:sticky desktop:top-4">
          <h2 className="font-semibold">{t('decision')}</h2>
          {canDecide && open.length > 0 ? (
            <>
              <p className="text-sm text-muted-foreground">{t('decisionHint')}</p>
              <ResolveForm listingId={listing.id} canPause={listing.canPause} />
            </>
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              {/* After deciding, the page re-renders with the new state: say what happened. */}
              {!canDecide ? t('readOnly') : listing.panelPausedAt ? t('paused') : lastOutcome === 'dismissed' ? t('dismissed') : t('nothingOpen')}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
