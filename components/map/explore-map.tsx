'use client';

// Map view of Explore (N5; docs/explorar.md → Mapa). Loaded only on demand through ExploreMapLazy,
// when the visitor picks "Mapa": every load counts toward Mapbox's free monthly quota (docs/mapa.md).
// Each location is its approximate area (an 800 m circle around the stored approximate center),
// never a point; the price label sits on that circle and opens a popup with a link to the listing.
import { useEffect, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { APPROX_AREA_RADIUS_M, circlePolygon } from '@/lib/domain/approximate-area';

const INK = '#0D0F14';
const MIAMI: [number, number] = [-80.1918, 25.7617];

export interface ExploreMapPin {
  id: string;
  href: string;
  title: string;
  /** Already formatted on the server ("$150"), or null without a price for the chosen rate. */
  priceLabel: string | null;
  lat: number;
  lng: number;
}

export interface ExploreMapProps {
  pins: ExploreMapPin[];
  label: string;
  unavailableLabel: string;
  openLabel: string;
  className?: string;
}

export default function ExploreMap({ pins, label, unavailableLabel, openLabel, className }: ExploreMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!container.current || !token) return;
    const areas = pins.map((p) => circlePolygon({ lat: p.lat, lng: p.lng }, APPROX_AREA_RADIUS_M));
    const map = new mapboxgl.Map({
      accessToken: token,
      container: container.current,
      style: 'mapbox://styles/mapbox/light-v11',
      center: MIAMI,
      zoom: 10,
      // The areas stay readable: no zooming in past the neighborhood.
      maxZoom: 14,
      cooperativeGestures: true,
    });
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right');

    if (areas.length > 0) {
      const ring = areas.flatMap((a) => a.coordinates[0]!);
      const lngs = ring.map(([lng]) => lng);
      const lats = ring.map(([, lat]) => lat);
      map.fitBounds(
        [
          [Math.min(...lngs), Math.min(...lats)],
          [Math.max(...lngs), Math.max(...lats)],
        ],
        { padding: 48, duration: 0 },
      );
    }

    map.on('load', () => {
      map.addSource('explore-areas', {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: areas.map((geometry) => ({ type: 'Feature' as const, properties: {}, geometry })),
        },
      });
      map.addLayer({ id: 'explore-areas-fill', type: 'fill', source: 'explore-areas', paint: { 'fill-color': INK, 'fill-opacity': 0.08 } });
      map.addLayer({
        id: 'explore-areas-line',
        type: 'line',
        source: 'explore-areas',
        paint: { 'line-color': INK, 'line-width': 1.5, 'line-dasharray': [2, 1.5] },
      });
    });
    map.on('error', () => setFailed(true));

    // Price labels: real buttons, so they work with the keyboard and screen readers. Text goes in
    // with textContent (listing titles are user content).
    const markers = pins.map((p) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className =
        'rounded-full border border-[#0D0F14] bg-white px-2.5 py-1 text-xs font-semibold text-[#0D0F14] shadow-sm hover:bg-[#0D0F14] hover:text-white focus-visible:outline-2';
      button.textContent = p.priceLabel ?? '•';
      button.setAttribute('aria-label', p.priceLabel ? `${p.title} · ${p.priceLabel}` : p.title);

      const body = document.createElement('div');
      body.className = 'grid gap-1 p-1 text-sm';
      const title = document.createElement('p');
      title.className = 'font-semibold';
      title.textContent = p.title;
      const link = document.createElement('a');
      link.href = p.href;
      link.className = 'font-medium underline underline-offset-4';
      link.textContent = openLabel;
      body.append(title, link);

      return new mapboxgl.Marker({ element: button })
        .setLngLat([p.lng, p.lat])
        .setPopup(new mapboxgl.Popup({ offset: 16, closeButton: true, maxWidth: '240px' }).setDOMContent(body))
        .addTo(map);
    });

    return () => {
      markers.forEach((m) => m.remove());
      map.remove();
    };
  }, [pins, token, openLabel]);

  if (!token || failed) {
    return (
      <div className={className} role="status">
        <p className="flex h-full items-center justify-center rounded-lg border bg-card p-6 text-sm text-muted-foreground">{unavailableLabel}</p>
      </div>
    );
  }

  return <div ref={container} role="region" aria-label={label} className={className} />;
}
