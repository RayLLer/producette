import { describe, expect, it } from 'vitest';
import {
  APPROX_AREA_MAX_OFFSET_RATIO,
  APPROX_AREA_RADIUS_M,
  approximateAreaCenter,
  circlePolygon,
  distanceMeters,
  MIAMI_CENTER,
} from './approximate-area';

// Deterministic "random" for tests.
function sequence(...values: number[]) {
  let i = 0;
  return () => values[i++ % values.length]!;
}

const exact = { lat: 25.7907, lng: -80.13 }; // Miami Beach

describe('approximateAreaCenter', () => {
  it('reglas del 28 de noviembre: 800 m de radio, centro movido hasta el 60%', () => {
    expect(APPROX_AREA_RADIUS_M).toBe(800);
    expect(APPROX_AREA_MAX_OFFSET_RATIO).toBe(0.6);
  });

  it('el centro nunca coincide con el lugar exacto y queda a como máximo 480 m', () => {
    for (const u of [0.01, 0.25, 0.5, 0.99]) {
      const center = approximateAreaCenter(exact, sequence(u, 0.3));
      const d = distanceMeters(exact, center);
      expect(d).toBeGreaterThan(0);
      expect(d).toBeLessThanOrEqual(APPROX_AREA_RADIUS_M * APPROX_AREA_MAX_OFFSET_RATIO + 1);
    }
  });

  it('el lugar exacto siempre queda dentro del círculo', () => {
    for (let i = 0; i < 200; i++) {
      const center = approximateAreaCenter(exact, Math.random);
      expect(distanceMeters(exact, center)).toBeLessThan(APPROX_AREA_RADIUS_M);
    }
  });

  it('tiene un desplazamiento mínimo, para que el centro nunca revele el lugar', () => {
    const center = approximateAreaCenter(exact, sequence(0, 0));
    expect(distanceMeters(exact, center)).toBeGreaterThanOrEqual(APPROX_AREA_RADIUS_M * 0.2 - 1);
  });

  it('rechaza coordenadas inválidas', () => {
    expect(() => approximateAreaCenter({ lat: 91, lng: 0 }, Math.random)).toThrow();
    expect(() => approximateAreaCenter({ lat: 0, lng: Number.NaN }, Math.random)).toThrow();
  });
});

describe('circlePolygon', () => {
  it('es un anillo GeoJSON cerrado con todos los puntos a la distancia del radio', () => {
    const polygon = circlePolygon(MIAMI_CENTER, 800, 32);
    expect(polygon.type).toBe('Polygon');
    const ring = polygon.coordinates[0]!;
    expect(ring).toHaveLength(33);
    expect(ring[0]).toEqual(ring[32]);
    for (const [lng, lat] of ring) {
      expect(distanceMeters(MIAMI_CENTER, { lat: lat!, lng: lng! })).toBeCloseTo(800, -1);
    }
  });
});

describe('distanceMeters', () => {
  it('Miami Beach a downtown Miami ≈ 6.5 km', () => {
    expect(distanceMeters(exact, MIAMI_CENTER) / 1000).toBeCloseTo(6.5, 0);
  });
});
