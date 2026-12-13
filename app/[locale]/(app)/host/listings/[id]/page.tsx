import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { getListingFormCatalog, getMyListing } from '@/lib/server/listings';
import { MIN_PHOTOS, missingForReview, needsOwnershipDeclaration, type MissingItem } from '@/lib/domain/listings';
import { hostReadiness } from '@/lib/server/listing-review';
import { listListingPhotos } from '@/lib/server/photos';
import { ListingForm } from './listing-form';
import { PhotoManager } from './photo-manager';
import { PauseToggle, SubmitForReview } from './review-controls';

// Items of "what is missing" that are fixed elsewhere: a link to where.
const FIX_LINK: Partial<Record<MissingItem, string>> = { identity: '/account/verification', payouts: '/host' };

type Props = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'HostListings.meta' });
  return { title: t('edit'), robots: { index: false, follow: false } };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Edit form of one of the Host's own listings. Someone else's id answers 404, like a missing one.
export default async function EditListingPage({ params }: Props) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!UUID.test(id)) notFound();
  const viewer = await requireOnboardedUser();
  const [listing, catalog, t] = await Promise.all([
    getMyListing(viewer.id, id),
    getListingFormCatalog(),
    getTranslations('HostListings'),
  ]);
  if (!listing) notFound();
  // The listing is the viewer's (checked above).
  const [photos, readiness, format] = await Promise.all([listListingPhotos(listing.id), hostReadiness(viewer.id), getFormatter()]);

  const name = (x: { nameEs: string; nameEn: string }) => (locale === 'en' ? x.nameEn : x.nameEs);
  const type = catalog.types.find((x) => x.key === listing.typeKey);
  const features = catalog.features
    .filter((f) => f.appliesTo === 'both' || f.appliesTo === listing.kind)
    .map((f) => ({ key: f.key, group: f.group as 'amenity' | 'equipment', name: name(f) }));
  const zones = catalog.zones.map((z) => ({ key: z.key, name: name(z) }));

  const missing = missingForReview({
    kind: listing.kind,
    primaryLocale: listing.primaryLocale,
    titleEs: listing.texts.titleEs,
    titleEn: listing.texts.titleEn,
    descriptionEs: listing.texts.descriptionEs,
    descriptionEn: listing.texts.descriptionEn,
    hourlyPriceCents: listing.hourlyPriceCents,
    minHours: listing.minHours,
    capacity: listing.capacity,
    zoneKey: listing.zoneKey,
    hasExactLocation: listing.location !== null,
    serviceZoneCount: listing.serviceZones.length,
    coversAllMiami: listing.coversAllMiami,
    photoCount: photos.length,
    ...readiness,
  });
  const editable = listing.status === 'draft' || listing.status === 'rejected';
  const title = (listing.primaryLocale === 'en' ? listing.texts.titleEn : listing.texts.titleEs) ?? '';

  return (
    <div className="grid gap-6">
      <Link href={listing.kind === 'service' ? '/host/listings?tab=service' : '/host/listings'} className="text-sm underline-offset-4 hover:underline">
        {t('back')}
      </Link>
      <header>
        <p className="text-sm text-muted-foreground">{type ? name(type) : listing.typeKey}</p>
        <h1 className="text-2xl font-bold tablet:text-3xl">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('form.statusLine', { status: t(`status.${listing.status}`) })}
        </p>
        {listing.status === 'rejected' && listing.rejectionReason && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {t('form.rejected', { reason: listing.rejectionReason })}
          </p>
        )}
      </header>

      <div className="grid gap-6 desktop:grid-cols-[1fr_300px] desktop:items-start">
        <div className="min-w-0">
          {editable ? (
            <div className="grid gap-6">
              <PhotoManager listingId={listing.id} title={title} initial={photos} minPhotos={MIN_PHOTOS} />
              {/* Once it can be sent, "Enviar a revisión" is the one coral button. */}
              <ListingForm listing={listing} features={features} zones={zones} saveSecondary={missing.length === 0} />
            </div>
          ) : (
            <p className="rounded-lg border bg-card p-5 text-sm">
              {listing.status === 'in_review' ? t('review.lockedInReview') : t('review.editSoon')}
            </p>
          )}
        </div>
        <aside aria-labelledby="status-title" className="grid gap-3 rounded-lg border bg-card p-5 desktop:sticky desktop:top-4">
          {editable ? (
            <>
              <h2 id="status-title" className="font-semibold">
                {missing.length === 0 ? t('review.readyTitle') : t('form.missingTitle')}
              </h2>
              {missing.length === 0 ? (
                <SubmitForReview listingId={listing.id} needsDeclaration={needsOwnershipDeclaration(listing.kind)} />
              ) : (
                <ul className="grid list-disc gap-1 pl-5 text-sm">
                  {missing.map((m) => (
                    <li key={m}>
                      {FIX_LINK[m] ? (
                        <Link href={FIX_LINK[m]!} className="underline underline-offset-4">
                          {t(`form.missing.${m}`, { min: MIN_PHOTOS })}
                        </Link>
                      ) : (
                        t(`form.missing.${m}`, { min: MIN_PHOTOS })
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <>
              <h2 id="status-title" className="font-semibold">
                {t(`status.${listing.status}`)}
              </h2>
              {listing.status === 'in_review' && (
                <p className="text-sm">
                  {listing.submittedAt
                    ? t('review.inReview', { date: format.dateTime(new Date(listing.submittedAt), { dateStyle: 'medium' }) })
                    : t('review.inReviewNoDate')}
                </p>
              )}
              {listing.status === 'published' && <p className="text-sm">{t('review.published')}</p>}
              {listing.status === 'paused' && <p className="text-sm">{t('review.paused')}</p>}
              {(listing.status === 'published' || listing.status === 'paused') && (
                <PauseToggle listingId={listing.id} paused={listing.status === 'paused'} />
              )}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
