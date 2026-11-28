'use client';

import { useTranslations } from 'next-intl';
import { ApproximateAreaMapLazy } from '@/components/map/approximate-area-map-lazy';
import type { LatLng } from '@/lib/domain/approximate-area';

export function MapPreview({ center, place }: { center: LatLng; place: string }) {
  const t = useTranslations('Map');
  return (
    <section className="mt-6">
      <ApproximateAreaMapLazy
        center={center}
        label={t('areaOf', { place })}
        unavailableLabel={t('unavailable')}
        className="h-72 w-full overflow-hidden rounded-lg border tablet:h-96"
      />
      <p className="mt-3 text-sm text-muted-foreground">
        {t('areaOf', { place })} · {t('exactAfterPayment')}
      </p>
    </section>
  );
}
