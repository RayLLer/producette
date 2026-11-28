'use client';

// Map with the approximate area of a location (docs/mapa.md). Loaded only on demand through
// ApproximateAreaMapLazy: every load counts toward Mapbox's 50,000 free loads per month.
// It receives the ALREADY APPROXIMATE center (stored with the listing); exact coordinates
// never reach the browser before payment. Brand: negro set outline, light fill (the
// protection green of the prototype is reserved for Pago Protegido, per the brand manual).
import { useEffect, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import {
  APPROX_AREA_RADIUS_M,
  circlePolygon,
  type LatLng,
} from '@/lib/domain/approximate-area';

const INK = '#0D0F14';

export interface ApproximateAreaMapProps {
  /** Approximate center (never the exact location). */
  center: LatLng;
  radiusM?: number;
  /** Accessible description, e.g. "Approximate area in Miami Beach". */
  label: string;
  unavailableLabel: string;
  className?: string;
}

export default function ApproximateAreaMap({
  center,
  radiusM = APPROX_AREA_RADIUS_M,
  label,
  unavailableLabel,
  className,
}: ApproximateAreaMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!container.current || !token) return;
    const area = circlePolygon(center, radiusM);
    const ring = area.coordinates[0]!;
    const lngs = ring.map(([lng]) => lng);
    const lats = ring.map(([, lat]) => lat);

    const map = new mapboxgl.Map({
      accessToken: token,
      container: container.current,
      style: 'mapbox://styles/mapbox/light-v11',
      bounds: [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      fitBoundsOptions: { padding: 32 },
      // The area stays readable: no zooming in past street level.
      maxZoom: 15,
      cooperativeGestures: true,
      attributionControl: true,
    });
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right');

    map.on('load', () => {
      map.addSource('approximate-area', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: area } });
      map.addLayer({
        id: 'approximate-area-fill',
        type: 'fill',
        source: 'approximate-area',
        paint: { 'fill-color': INK, 'fill-opacity': 0.1 },
      });
      map.addLayer({
        id: 'approximate-area-line',
        type: 'line',
        source: 'approximate-area',
        paint: { 'line-color': INK, 'line-width': 2, 'line-dasharray': [2, 1.5] },
      });
    });
    map.on('error', () => setFailed(true));

    return () => map.remove();
  }, [center, radiusM, token]);

  if (!token || failed) {
    return (
      <div className={className} role="status">
        <p className="flex h-full items-center justify-center rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          {unavailableLabel}
        </p>
      </div>
    );
  }

  return <div ref={container} role="img" aria-label={label} className={className} />;
}
