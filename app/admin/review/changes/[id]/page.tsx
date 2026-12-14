import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/lib/server/auth';
import { getRevisionForReview } from '@/lib/server/listing-revisions';
import { listListingPhotos } from '@/lib/server/photos';
import { listCatalog } from '@/lib/server/catalog';
import type { ReviewedFields } from '@/lib/domain/listing-revisions';
import { DecisionForm } from '../../decision-form';

export const metadata: Metadata = { title: 'Revisar cambios · Panel · Producette' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Changes to a published listing (N3 4b): before (what clients see now) and after (what the
// Host sent), plus the new photos. Approving makes "after" the live version.
export default async function ReviewChangesPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireRole(['admin', 'soporte', 'finanzas']);
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [rev, catalog, t] = await Promise.all([getRevisionForReview(id), listCatalog(), getTranslations('Admin.review')]);
  if (!rev) notFound();
  // Paused by the panel over a report (N5 3c): approving publishes it again, so every photo is
  // shown (the Host may have only deleted some), not just the new ones.
  const panelPaused = rev.panelPauseReason !== null;
  const photos = (await listListingPhotos(rev.listingId)).filter((p) => panelPaused || !p.approved);
  const canDecide = (viewer.role === 'admin' || viewer.role === 'soporte') && rev.status === 'in_review';
  const zone = (k: string | null) => catalog.zones.find((z) => z.key === k)?.nameEs ?? k ?? '—';

  const texts = (f: ReviewedFields) => (
    <>
      <p className="font-medium">{f.titleEs ?? '—'}</p>
      {f.titleEn && <p className="text-muted-foreground">EN: {f.titleEn}</p>}
      <p className="mt-2 whitespace-pre-line">{f.descriptionEs ?? '—'}</p>
      {f.descriptionEn && <p className="mt-2 whitespace-pre-line text-muted-foreground">EN: {f.descriptionEn}</p>}
    </>
  );
  const location = (f: ReviewedFields) =>
    rev.kind === 'location' ? (
      <>
        <p>{zone(f.zoneKey)}</p>
        <p>{f.address ?? '—'}</p>
        {f.lat !== null && (
          <p className="text-muted-foreground">
            {f.lat}, {f.lng}
          </p>
        )}
      </>
    ) : (
      <p>{f.coversAllMiami ? t('fields.allMiami') : f.serviceZones.map(zone).join(', ') || '—'}</p>
    );

  return (
    <div className="grid gap-6">
      <Link href="/admin/review" className="text-sm underline-offset-4 hover:underline">
        {t('back')}
      </Link>
      <header>
        <p className="text-sm text-muted-foreground">
          {t('changesOf')} · {rev.hostName ?? t('noName')}
        </p>
        <h1 className="text-2xl font-bold tablet:text-3xl">{(rev.before.primaryLocale === 'en' ? rev.before.titleEn : rev.before.titleEs) ?? ''}</h1>
        <Link href={`/admin/review/${rev.listingId}`} className="text-sm underline underline-offset-4">
          {t('seeListing')}
        </Link>
        {panelPaused && (
          <p className="mt-3 rounded-md border border-primary/40 bg-card p-3 text-sm">
            {t('panelPaused', { reason: rev.panelPauseReason! })}{' '}
            <Link href={`/admin/reports/${rev.listingId}`} className="underline underline-offset-4">
              {t('seeReports')}
            </Link>
          </p>
        )}
      </header>

      <div className="grid gap-6 desktop:grid-cols-[1fr_320px] desktop:items-start">
        <div className="grid min-w-0 gap-6">
          {rev.changed.includes('texts') && <Compare title={t('texts')} before={texts(rev.before)} after={texts(rev.after)} t={t} />}
          {rev.changed.includes('location') && (
            <Compare title={t('location')} before={location(rev.before)} after={location(rev.after)} t={t} />
          )}
          {photos.length > 0 && (
            <section className="grid gap-3 rounded-lg border bg-card p-5">
              <h2 className="font-semibold">{panelPaused ? t('allPhotos', { count: photos.length }) : t('newPhotos', { count: photos.length })}</h2>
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
          )}
        </div>
        <aside className="grid gap-4 rounded-lg border bg-card p-5 desktop:sticky desktop:top-4">
          <h2 className="font-semibold">{t('decision')}</h2>
          {canDecide ? (
            <DecisionForm listingId={rev.revisionId} target="revision" />
          ) : (
            <p className="text-sm text-muted-foreground">
              {/* After deciding, the page re-renders with the new status: say what happened. */}
              {rev.status === 'in_review'
                ? t('readOnly')
                : rev.status === 'approved'
                  ? t('changesApproved')
                  : rev.status === 'draft'
                    ? t('changesRejected')
                    : t('notInReview')}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}

function Compare({
  title,
  before,
  after,
  t,
}: {
  title: string;
  before: ReactNode;
  after: ReactNode;
  t: Awaited<ReturnType<typeof getTranslations<'Admin.review'>>>;
}) {
  return (
    <section className="grid gap-3 rounded-lg border bg-card p-5">
      <h2 className="font-semibold">{title}</h2>
      <div className="grid gap-4 text-sm tablet:grid-cols-2">
        <div className="grid gap-1 rounded-md bg-muted/50 p-3">
          <p className="text-xs font-medium uppercase text-muted-foreground">{t('before')}</p>
          {before}
        </div>
        <div className="grid gap-1 rounded-md border p-3">
          <p className="text-xs font-medium uppercase text-muted-foreground">{t('after')}</p>
          {after}
        </div>
      </div>
    </section>
  );
}
