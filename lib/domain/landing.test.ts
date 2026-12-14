import { describe, expect, it } from 'vitest';
import { LANDING_TILES_MAX, categoryTiles, showsSampleTestimonials } from './landing';

describe('showsSampleTestimonials: testimonios ficticios solo para diseñar (decisión del 14 de diciembre)', () => {
  it('en desarrollo y staging sí; en producción nunca', () => {
    expect(showsSampleTestimonials('local')).toBe(true);
    expect(showsSampleTestimonials('staging')).toBe(true);
    expect(showsSampleTestimonials('production')).toBe(false);
  });
});

describe('categoryTiles: categorías de la landing', () => {
  const types = [
    { key: 'loft', sortOrder: 10 },
    { key: 'rooftop', sortOrder: 20 },
    { key: 'casa', sortOrder: 30 },
    { key: 'catering', sortOrder: 10 },
  ];

  it('solo las que tienen publicaciones, de más a menos; empate por el orden del catálogo', () => {
    const listings = [
      { id: 'a', typeKey: 'casa', score: 50 },
      { id: 'b', typeKey: 'rooftop', score: 40 },
      { id: 'c', typeKey: 'casa', score: 70 },
      { id: 'd', typeKey: 'loft', score: 10 },
    ];
    expect(categoryTiles(types, listings)).toEqual([
      { typeKey: 'casa', count: 2, coverListingId: 'c' },
      { typeKey: 'loft', count: 1, coverListingId: 'd' },
      { typeKey: 'rooftop', count: 1, coverListingId: 'b' },
    ]);
  });

  it('la portada es la mejor del ranking; sin ranking, cuenta como la última', () => {
    const tiles = categoryTiles(types, [
      { id: 'x', typeKey: 'loft', score: null },
      { id: 'y', typeKey: 'loft', score: 5 },
    ]);
    expect(tiles[0]!.coverListingId).toBe('y');
  });

  it('ignora tipos inactivos (no están en el catálogo activo) y corta en el máximo', () => {
    expect(categoryTiles(types, [{ id: 'z', typeKey: 'yate', score: 99 }])).toEqual([]);
    const many = Array.from({ length: 20 }, (_, i) => ({ key: `t${i}`, sortOrder: i }));
    const listings = many.map((t, i) => ({ id: `l${i}`, typeKey: t.key, score: i }));
    expect(categoryTiles(many, listings)).toHaveLength(LANDING_TILES_MAX);
  });
});
