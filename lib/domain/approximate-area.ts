/**
 * Approximate area of a location on the public map (alcance line 48; the exact address is
 * shown only after payment). Decision of 2026-11-28, docs/mapa.md:
 * - The map shows a circle of 800 m radius, never a point.
 * - Its center is the exact location moved in a random direction by 20% to 60% of the radius.
 *   It is computed ONCE when the address is saved and stored with the listing, so the exact
 *   place is always inside the circle and looking at it many times reveals nothing (a new
 *   random offset per request could be averaged out). The 20% minimum keeps the center from
 *   landing on the place itself.
 * - The exact coordinates never reach the browser before payment.
 */

export interface LatLng {
  lat: number;
  lng: number;
}

export const APPROX_AREA_RADIUS_M = 800;
export const APPROX_AREA_MAX_OFFSET_RATIO = 0.6;
export const APPROX_AREA_MIN_OFFSET_RATIO = 0.2;

/** Downtown Miami: initial view of maps without a location. */
export const MIAMI_CENTER: LatLng = { lat: 25.7617, lng: -80.1918 };

const EARTH_RADIUS_M = 6_371_008.8;

/**
 * Center of the approximate circle for an exact location. `random` returns [0, 1) and is
 * injectable for tests; production passes a cryptographically secure source.
 * Points are spread evenly over the ring between the minimum and maximum offset.
 */
export function approximateAreaCenter(exact: LatLng, random: () => number): LatLng {
  assertLatLng(exact);
  const min = APPROX_AREA_RADIUS_M * APPROX_AREA_MIN_OFFSET_RATIO;
  const max = APPROX_AREA_RADIUS_M * APPROX_AREA_MAX_OFFSET_RATIO;
  const distance = Math.sqrt(random() * (max * max - min * min) + min * min);
  const bearing = random() * 2 * Math.PI;
  return destination(exact, distance, bearing);
}

/** GeoJSON polygon approximating a circle (closed ring, [lng, lat] order). */
export function circlePolygon(
  center: LatLng,
  radiusM: number = APPROX_AREA_RADIUS_M,
  steps = 64,
): { type: 'Polygon'; coordinates: [number, number][][] } {
  assertLatLng(center);
  const ring: [number, number][] = [];
  for (let i = 0; i < steps; i++) {
    const p = destination(center, radiusM, (i / steps) * 2 * Math.PI);
    ring.push([p.lng, p.lat]);
  }
  ring.push(ring[0]!);
  return { type: 'Polygon', coordinates: [ring] };
}

/** Great-circle distance in meters (haversine). */
export function distanceMeters(a: LatLng, b: LatLng): number {
  const φ1 = rad(a.lat);
  const φ2 = rad(b.lat);
  const dφ = rad(b.lat - a.lat);
  const dλ = rad(b.lng - a.lng);
  const h = Math.sin(dφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(dλ / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

function destination(from: LatLng, distanceM: number, bearingRad: number): LatLng {
  const δ = distanceM / EARTH_RADIUS_M;
  const φ1 = rad(from.lat);
  const λ1 = rad(from.lng);
  const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(bearingRad));
  const λ2 =
    λ1 + Math.atan2(Math.sin(bearingRad) * Math.sin(δ) * Math.cos(φ1), Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
  return { lat: deg(φ2), lng: ((deg(λ2) + 540) % 360) - 180 };
}

function assertLatLng(p: LatLng) {
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) {
    throw new RangeError('Invalid coordinates');
  }
}

function rad(d: number) {
  return (d * Math.PI) / 180;
}

function deg(r: number) {
  return (r * 180) / Math.PI;
}
