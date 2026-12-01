'use client';

// Map where the Host marks the exact place of a location (decision of 2026-12-01: typed address
// + pin, no Mapbox geocoding, whose results cannot be stored without paid permanent geocoding).
// Only the listing's own Host sees this pin; the public page gets the approximate center.
// Loaded on demand through LocationPinMapLazy (every load counts toward Mapbox's free tier).
import { useEffect, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { MIAMI_CENTER, type LatLng } from '@/lib/domain/approximate-area';

const INK = '#0D0F14';

export interface LocationPinMapProps {
  value: LatLng | null;
  onChange: (p: LatLng) => void;
  label: string;
  unavailableLabel: string;
  className?: string;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6; // ~10 cm: enough, and stable in the form

export default function LocationPinMap({ value, onChange, label, unavailableLabel, className }: LocationPinMapProps) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<mapboxgl.Map | null>(null);
  const marker = useRef<mapboxgl.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  const token = process.env.NEXT_PUBLIC_MAPBOX_TOKEN;
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // Create the map once.
  useEffect(() => {
    if (!container.current || !token) return;
    const start = value ?? MIAMI_CENTER;
    const m = new mapboxgl.Map({
      accessToken: token,
      container: container.current,
      style: 'mapbox://styles/mapbox/streets-v12',
      center: [start.lng, start.lat],
      zoom: value ? 16 : 11,
      cooperativeGestures: true,
    });
    m.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right');
    const place = (p: LatLng) => {
      const next = { lat: round(p.lat), lng: round(p.lng) };
      if (!marker.current) {
        marker.current = new mapboxgl.Marker({ color: INK, draggable: true }).setLngLat([next.lng, next.lat]).addTo(m);
        marker.current.on('dragend', () => {
          const ll = marker.current!.getLngLat();
          onChangeRef.current({ lat: round(ll.lat), lng: round(ll.lng) });
        });
      } else {
        marker.current.setLngLat([next.lng, next.lat]);
      }
      return next;
    };
    if (value) place(value);
    // A single tap or click places the pin (WCAG 2.5.7: dragging is not the only way).
    m.on('click', (e) => onChangeRef.current(place({ lat: e.lngLat.lat, lng: e.lngLat.lng })));
    m.on('error', () => setFailed(true));
    map.current = m;
    return () => {
      marker.current = null;
      m.remove();
      map.current = null;
    };
    // The map is created once; later value changes move the marker (effect below).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // Coordinates typed by hand move the marker too.
  useEffect(() => {
    const m = map.current;
    if (!m || !value) return;
    if (!marker.current) {
      marker.current = new mapboxgl.Marker({ color: INK, draggable: true }).setLngLat([value.lng, value.lat]).addTo(m);
      marker.current.on('dragend', () => {
        const ll = marker.current!.getLngLat();
        onChangeRef.current({ lat: round(ll.lat), lng: round(ll.lng) });
      });
    } else {
      const cur = marker.current.getLngLat();
      if (cur.lat !== value.lat || cur.lng !== value.lng) marker.current.setLngLat([value.lng, value.lat]);
    }
  }, [value]);

  if (!token || failed) {
    return (
      <div className={className} role="status">
        <p className="flex h-full items-center justify-center rounded-lg border bg-card p-6 text-sm text-muted-foreground">
          {unavailableLabel}
        </p>
      </div>
    );
  }
  return <div ref={container} role="application" aria-label={label} className={className} />;
}
