import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { appEnv } from '@/lib/app-env';
import { approximateAreaCenter } from '@/lib/domain/approximate-area';
import { MapPreview } from './map-preview';

// Development-only page (Paso 8): shows the approximate-area map with a sample location.
// It does not exist in production. Real maps arrive with the listing page and Explorar.
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'MapPreview.meta' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Sample place in Miami Beach and a FIXED offset, as a real listing would store it.
const SAMPLE_EXACT = { lat: 25.7907, lng: -80.13 };
const SAMPLE_RANDOM = [0.42, 0.17];

export default async function MapPreviewPage({ params }: { params: Promise<{ locale: string }> }) {
  if (appEnv === 'production') notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('MapPreview');

  let i = 0;
  const center = approximateAreaCenter(SAMPLE_EXACT, () => SAMPLE_RANDOM[i++ % SAMPLE_RANDOM.length]!);

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10 tablet:px-6">
      <h1 className="text-2xl font-semibold">{t('title')}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{t('description')}</p>
      <MapPreview center={center} place={t('place')} />
    </main>
  );
}
