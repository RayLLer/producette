import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { z } from 'zod';
import { Link } from '@/i18n/navigation';
import { getViewer } from '@/lib/server/auth';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { getReportTarget } from '@/lib/server/listing-reports';
import { publicStorageUrl } from '@/lib/server/supabase-admin';
import { ReportForm } from './report-form';

type Props = { params: Promise<{ locale: string; listing: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'ListingReport' });
  return { title: t('metaTitle'), robots: { index: false, follow: false } };
}

// "No coincide con las fotos" (N5 3c; decisions of 2026-12-14): signed-in people only, about a
// published listing that isn't theirs, one open report per person and listing.
export default async function ReportPage({ params }: Props) {
  const { locale, listing } = await params;
  setRequestLocale(locale);
  const id = z.uuid().safeParse(listing);
  if (!id.success) notFound();
  // Not signed in: log in first and come back here.
  if (!(await getViewer())) redirect(`/${locale}/login?next=${encodeURIComponent(`/${locale}/report/${id.data}`)}`);
  const viewer = await requireOnboardedUser();
  const target = await getReportTarget(viewer, id.data);
  if (!target) notFound();
  const t = await getTranslations('ListingReport');
  const back = `/listings/${target.id}`;

  return (
    <main className="mx-auto grid max-w-2xl gap-6 px-4 py-8 tablet:px-6 desktop:py-12">
      <header className="grid gap-2">
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
      </header>

      <div className="flex items-center gap-4 rounded-lg border bg-card p-4">
        {target.coverPath && (
          // eslint-disable-next-line @next/next/no-img-element -- already resized WebP from Storage
          <img src={publicStorageUrl('listing-photos', target.coverPath)} alt="" width={96} height={64} className="h-16 w-24 shrink-0 rounded-md object-cover" />
        )}
        {/* The title as the Host wrote it (CLAUDE.md: original language). */}
        <p className="min-w-0 font-medium">{target.title}</p>
      </div>

      {target.state === 'ok' ? (
        <ReportForm listingId={target.id} backHref={back} />
      ) : (
        <div className="grid gap-3">
          <p role="status" className="rounded-md bg-secondary p-4 text-sm text-secondary-foreground">
            {t(target.state === 'ownListing' ? 'ownListing' : 'alreadyReported')}
          </p>
          <Link href={back} className="text-sm underline underline-offset-4">
            {t('back')}
          </Link>
        </div>
      )}
    </main>
  );
}
