import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations } from 'next-intl/server';
import { requireRole } from '@/lib/server/auth';
import { getListingForReview } from '@/lib/server/listing-review';
import { listListingPhotos } from '@/lib/server/photos';
import { listCatalog } from '@/lib/server/catalog';
import { DecisionForm } from '../decision-form';

export const metadata: Metadata = { title: 'Revisar publicación · Panel · Producette' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// One listing to review: everything the Host filled in, the photos, the exact address (the
// panel may check it) and the Host's status. Texts are shown as the Host wrote them.
export default async function ReviewListingPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireRole(['admin', 'soporte', 'finanzas']);
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [listing, photos, catalog, t, format] = await Promise.all([
    getListingForReview(id),
    listListingPhotos(id),
    listCatalog(),
    getTranslations('Admin.review'),
    getFormatter(),
  ]);
  if (!listing) notFound();

  const canDecide = (viewer.role === 'admin' || viewer.role === 'soporte') && listing.status === 'in_review';
  const nameOf = (list: { key: string; nameEs: string }[], key: string | null) => list.find((x) => x.key === key)?.nameEs ?? key;
  const money = (cents: number | null) => (cents === null ? '—' : format.number(cents / 100, { style: 'currency', currency: 'USD' }));
  const date = (d: string | null) => (d ? format.dateTime(new Date(d), { dateStyle: 'medium', timeStyle: 'short' }) : '—');
  const text = (es: string | null, en: string | null) => (
    <>
      {es && <p className="whitespace-pre-line">{es}</p>}
      {en && <p className="mt-2 whitespace-pre-line text-muted-foreground">EN: {en}</p>}
      {!es && !en && '—'}
    </>
  );

  return (
    <div className="grid gap-6">
      <Link href="/admin/review" className="text-sm underline-offset-4 hover:underline">
        {t('back')}
      </Link>
      <header>
        <p className="text-sm text-muted-foreground">
          {t(`kind.${listing.kind as 'location' | 'service'}`)} · {nameOf(catalog.types, listing.typeKey)} · {t(`status.${listing.status as 'in_review'}`)}
        </p>
        <h1 className="text-2xl font-bold tablet:text-3xl">{(listing.primaryLocale === 'en' ? listing.titleEn : listing.titleEs) ?? ''}</h1>
      </header>

      <div className="grid gap-6 desktop:grid-cols-[1fr_320px] desktop:items-start">
        <div className="grid min-w-0 gap-6">
          <Section title={t('photos', { count: photos.length })}>
            {photos.length === 0 ? (
              <p className="text-sm text-muted-foreground">—</p>
            ) : (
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
            )}
          </Section>

          <Section title={t('texts')}>
            <Row label={t('fields.title')}>{text(listing.titleEs, listing.titleEn)}</Row>
            <Row label={t('fields.description')}>{text(listing.descriptionEs, listing.descriptionEn)}</Row>
            <Row label={t('fields.rules')}>{text(listing.rulesEs, listing.rulesEn)}</Row>
            <Row label={t('fields.extras')}>{text(listing.extrasEs, listing.extrasEn)}</Row>
          </Section>

          <Section title={t('details')}>
            <Row label={t('fields.price')}>
              {money(listing.hourlyPriceCents)} · {t('fields.minHours', { hours: listing.minHours ?? 0 })}
            </Row>
            <Row label={t('fields.otherPrices')}>
              {t('fields.otherPricesValue', {
                day: money(listing.dailyPriceCents),
                overtime: money(listing.overtimeHourlyCents),
                cleaning: money(listing.cleaningFeeCents),
              })}
            </Row>
            {listing.kind === 'location' && <Row label={t('fields.capacity')}>{listing.capacity ?? '—'}</Row>}
            <Row label={t('fields.included')}>
              {listing.featureKeys.map((k) => nameOf(catalog.features, k)).join(', ') || '—'}
            </Row>
            {listing.kind === 'location' && (
              <>
                <Row label={t('fields.parking')}>{text(listing.parkingEs, listing.parkingEn)}</Row>
                <Row label={t('fields.loading')}>{text(listing.loadingAccessEs, listing.loadingAccessEn)}</Row>
              </>
            )}
            <Row label={t('fields.flags')}>
              {[
                listing.instantBook && t('fields.instantBook'),
                listing.hasFilmingPermits && t('fields.permits'),
                listing.requiresCoi && t('fields.coi'),
              ]
                .filter(Boolean)
                .join(' · ') || '—'}
            </Row>
          </Section>

          <Section title={t('location')}>
            {listing.kind === 'location' ? (
              <>
                <Row label={t('fields.zone')}>{nameOf(catalog.zones, listing.zoneKey) ?? '—'}</Row>
                <Row label={t('fields.address')}>
                  {listing.location
                    ? `${listing.location.address} (${listing.location.lat}, ${listing.location.lng})`
                    : '—'}
                </Row>
                <Row label={t('fields.ownership')}>{date(listing.ownershipDeclaredAt)}</Row>
              </>
            ) : (
              <Row label={t('fields.serviceZones')}>
                {listing.coversAllMiami
                  ? t('fields.allMiami')
                  : listing.serviceZones.map((k) => nameOf(catalog.zones, k)).join(', ') || '—'}
              </Row>
            )}
          </Section>
        </div>

        <aside className="grid gap-4 rounded-lg border bg-card p-5 desktop:sticky desktop:top-4">
          <h2 className="font-semibold">{t('host')}</h2>
          <dl className="grid gap-2 text-sm">
            <Pair label={t('fields.hostName')}>{listing.hostName ?? t('noName')}</Pair>
            <Pair label={t('fields.identity')}>{listing.identityVerified ? t('yes') : t('no')}</Pair>
            <Pair label={t('fields.founder')}>{listing.founderNumber ?? t('no')}</Pair>
            <Pair label={t('fields.sent')}>{date(listing.submittedAt)}</Pair>
          </dl>
          {canDecide ? (
            <DecisionForm listingId={listing.id} />
          ) : (
            <p className="text-sm text-muted-foreground">
              {/* After deciding, the page re-renders with the new status: say what happened. */}
              {listing.status === 'in_review'
                ? t('readOnly')
                : listing.status === 'published'
                  ? t('approved')
                  : listing.status === 'rejected'
                    ? `${t('rejected')} ${listing.rejectionReason ?? ''}`
                    : t('notInReview')}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-3 rounded-lg border bg-card p-5">
      <h2 className="font-semibold">{title}</h2>
      <div className="grid gap-3 text-sm">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <dl className="grid gap-1 tablet:grid-cols-[180px_1fr]">
      <dt className="font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </dl>
  );
}

function Pair({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}
