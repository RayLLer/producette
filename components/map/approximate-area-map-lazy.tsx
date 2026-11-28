'use client';

import dynamic from 'next/dynamic';
import type { ApproximateAreaMapProps } from './approximate-area-map';

// mapbox-gl only runs in the browser and is heavy: load it on demand, never on the server.
export const ApproximateAreaMapLazy = dynamic<ApproximateAreaMapProps>(() => import('./approximate-area-map'), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse rounded-lg bg-muted" aria-hidden="true" />,
});
