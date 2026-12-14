'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { MapPin } from 'lucide-react';
import { ApproximateAreaMapLazy } from '@/components/map/approximate-area-map-lazy';
import type { LatLng } from '@/lib/domain/approximate-area';

// The approximate area of a location. Mapbox only loads when the visitor asks for it: each load
// counts toward the free monthly quota (docs/mapa.md), and most visits never look at the map.
export function AreaMap({ center, place }: { center: LatLng; place: string }) {
  const t = useTranslations('Map');
  const tl = useTranslations('PublicListing.location');
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-48 w-full items-center justify-center gap-2 rounded-lg border bg-muted text-sm font-medium underline-offset-4 hover:underline tablet:h-64"
      >
        <MapPin className="size-4" aria-hidden="true" />
        {tl('showMap')}
      </button>
    );
  }
  return (
    <ApproximateAreaMapLazy
      center={center}
      label={t('areaOf', { place })}
      unavailableLabel={t('unavailable')}
      className="h-64 w-full overflow-hidden rounded-lg border tablet:h-80"
    />
  );
}
