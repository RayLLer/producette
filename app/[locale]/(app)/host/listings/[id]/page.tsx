import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { getListingFormCatalog, getMyListing } from '@/lib/server/listings';
import { MIN_PHOTOS, missingForReview } from '@/lib/domain/listings';
import { listListingPhotos } from '@/lib/server/photos';
import { ListingForm } from './listing-form';
import { PhotoManager } from './photo-manager';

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
  const photos = await listListingPhotos(listing.id); // the listing is the viewer's (checked above)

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
    // The declaration is signed when sending to review (N3, part 4); it is listed so the Host knows.
    ownershipDeclared: listing.ownershipDeclared,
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
              <ListingForm listing={listing} features={features} zones={zones} />
            </div>
          ) : (
            <p className="rounded-lg border bg-card p-5 text-sm">{t('form.notEditable')}</p>
          )}
        </div>
        <aside aria-labelledby="missing-title" className="grid gap-3 rounded-lg border bg-card p-5 desktop:sticky desktop:top-4">
          <h2 id="missing-title" className="font-semibold">
            {t('form.missingTitle')}
          </h2>
          {missing.length === 0 ? (
            <p className="text-sm">{t('form.missingNone')}</p>
          ) : (
            <ul className="grid list-disc gap-1 pl-5 text-sm">
              {missing.map((m) => (
                <li key={m}>{t(`form.missing.${m}`, { min: MIN_PHOTOS })}</li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
