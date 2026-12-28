import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getFormatter, getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { hasInstantConsent } from '@/lib/server/contracts';
import { getListingFormCatalog, getMyListing, type MyListing } from '@/lib/server/listings';
import { MIN_PHOTOS, missingForReview, needsOwnershipDeclaration, type MissingItem } from '@/lib/domain/listings';
import { editsLive } from '@/lib/domain/listing-revisions';
import { hostReadiness } from '@/lib/server/listing-review';
import { getRevisionView, type RevisionView } from '@/lib/server/listing-revisions';
import { listListingPhotos } from '@/lib/server/photos';
import { ListingForm } from './listing-form';
import { PhotoManager } from './photo-manager';
import { PauseToggle, RevisionControls, SubmitForReview } from './review-controls';

// Items of "what is missing" that are fixed elsewhere: a link to where.
const FIX_LINK: Partial<Record<MissingItem, string>> = { identity: '/account/verification', payouts: '/host' };

type Props = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'HostListings.meta' });
  return { title: t('edit'), robots: { index: false, follow: false } };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The form of a published listing shows the pending values of the reviewed fields, if any. */
function withRevision(listing: MyListing, revision: RevisionView | null): MyListing {
  if (!revision) return listing;
  const f = revision.fields;
  return {
    ...listing,
    primaryLocale: f.primaryLocale,
    texts: { ...listing.texts, titleEs: f.titleEs, titleEn: f.titleEn, descriptionEs: f.descriptionEs, descriptionEn: f.descriptionEn },
    zoneKey: f.zoneKey,
    coversAllMiami: f.coversAllMiami,
    serviceZones: f.serviceZones,
    location: f.address && f.lat !== null && f.lng !== null ? { address: f.address, lat: f.lat, lng: f.lng } : listing.location,
  };
}

// Edit form of one of the Host's own listings. Someone else's id answers 404, like a missing one.
// Drafts and rejected listings are edited whole; published and paused ones follow the rule of
// N3 part 4b (minor changes at once, reviewed ones wait for the panel).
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
  const live = editsLive(listing.status);
  const [photos, readiness, format, instantConsent, revision] = await Promise.all([
    listListingPhotos(listing.id),
    hostReadiness(viewer.id),
    getFormatter(),
    hasInstantConsent(viewer.id),
    live ? getRevisionView(listing.id) : Promise.resolve(null),
  ]);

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
    hasWeeklyHours: listing.weeklyHours.length > 0,
    ...readiness,
  });
  const editable = listing.status === 'draft' || listing.status === 'rejected';
  const title = (listing.primaryLocale === 'en' ? listing.texts.titleEn : listing.texts.titleEs) ?? '';
  const hasPending = Boolean(revision && (revision.changed.length > 0 || revision.newPhotos > 0));
  // Paused by the panel over a report (N5 3c): comes back only through review.
  const panelPaused = listing.status === 'paused' && listing.panelPauseReason !== null;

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
        {panelPaused && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {t('panelPause.reason', { reason: listing.panelPauseReason! })}
          </p>
        )}
      </header>

      <div className="grid gap-6 desktop:grid-cols-[1fr_300px] desktop:items-start">
        <div className="min-w-0">
          {editable || live ? (
            <div className="grid gap-6">
              {live && <p className="rounded-lg border bg-card p-4 text-sm">{panelPaused ? t('panelPause.rule') : t('changes.rule')}</p>}
              <PhotoManager listingId={listing.id} title={title} initial={photos} minPhotos={MIN_PHOTOS} live={live && !panelPaused} />
              {/* Once it can be sent, "Enviar a revisión" / "Enviar cambios" is the one coral button. */}
              <ListingForm
                listing={withRevision(listing, revision)}
                features={features}
                zones={zones}
                saveSecondary={editable ? missing.length === 0 : panelPaused ? revision?.status !== 'in_review' : hasPending && revision?.status === 'draft'}
                live={live}
                instantConsent={instantConsent}
              />
            </div>
          ) : (
            <p className="rounded-lg border bg-card p-5 text-sm">{t('review.lockedInReview')}</p>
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
                {panelPaused ? t('panelPause.title') : t(`status.${listing.status}`)}
              </h2>
              {listing.status === 'in_review' && (
                <p className="text-sm">
                  {listing.submittedAt
                    ? t('review.inReview', { date: format.dateTime(new Date(listing.submittedAt), { dateStyle: 'medium' }) })
                    : t('review.inReviewNoDate')}
                </p>
              )}
              {listing.status === 'published' && (
                <>
                  <p className="text-sm">{t('review.published')}</p>
                  {listing.weeklyHours.length === 0 && <p className="text-sm font-medium text-coral-text">{t('review.noHoursHidden')}</p>}
                  <Link href={`/listings/${listing.id}`} className="text-sm font-medium underline underline-offset-4">
                    {t('review.viewPublic')}
                  </Link>
                </>
              )}
              {listing.status === 'paused' && !panelPaused && <p className="text-sm">{t('review.paused')}</p>}
              {live && !panelPaused && <PauseToggle listingId={listing.id} paused={listing.status === 'paused'} />}
              {panelPaused && (
                <div className="grid gap-2">
                  {revision?.status === 'in_review' ? (
                    <p className="text-sm">
                      {revision.submittedAt
                        ? t('panelPause.inReview', { date: format.dateTime(new Date(revision.submittedAt), { dateStyle: 'medium' }) })
                        : t('review.inReviewNoDate')}
                    </p>
                  ) : (
                    <>
                      <p className="text-sm">{t('panelPause.body')}</p>
                      {revision && hasPending && (
                        <ul className="grid list-disc gap-1 pl-5 text-sm">
                          {revision.changed.map((g) => (
                            <li key={g}>{t(`changes.groups.${g}`)}</li>
                          ))}
                          {revision.newPhotos > 0 && <li>{t('changes.newPhotos', { count: revision.newPhotos })}</li>}
                        </ul>
                      )}
                      {revision?.rejectionReason && (
                        <p role="alert" className="text-sm text-destructive">
                          {t('changes.rejected', { reason: revision.rejectionReason })}
                        </p>
                      )}
                      <RevisionControls listingId={listing.id} canSubmit canDiscard={Boolean(revision && hasPending)} submitLabel={t('panelPause.submit')} />
                    </>
                  )}
                </div>
              )}
            </>
          )}

          {live && !panelPaused && revision && hasPending && (
            <section aria-labelledby="changes-title" className="grid gap-2 border-t pt-3">
              <h3 id="changes-title" className="font-semibold">
                {revision.status === 'in_review' ? t('changes.inReviewTitle') : t('changes.pendingTitle')}
              </h3>
              <ul className="grid list-disc gap-1 pl-5 text-sm">
                {revision.changed.map((g) => (
                  <li key={g}>{t(`changes.groups.${g}`)}</li>
                ))}
                {revision.newPhotos > 0 && <li>{t('changes.newPhotos', { count: revision.newPhotos })}</li>}
              </ul>
              {revision.rejectionReason && revision.status === 'draft' && (
                <p role="alert" className="text-sm text-destructive">
                  {t('changes.rejected', { reason: revision.rejectionReason })}
                </p>
              )}
              {revision.status === 'in_review' ? (
                <p className="text-sm">
                  {revision.submittedAt
                    ? t('changes.inReview', { date: format.dateTime(new Date(revision.submittedAt), { dateStyle: 'medium' }) })
                    : t('review.inReviewNoDate')}
                </p>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">{t('changes.pendingBody')}</p>
                  <RevisionControls listingId={listing.id} canSubmit />
                </>
              )}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
