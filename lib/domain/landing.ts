/**
 * Landing (N5 part 3; alcance 46–47; prototype "Inicio"). Pure rules; the data comes from
 * lib/server/explore.ts with the same visibility as Explore.
 */

/**
 * The testimonials of the prototype are fictional (decision of 2026-12-14): shown only in
 * local development and staging, to design the page. Production hides the section until there are
 * real testimonials with their authors' permission.
 */
export function showsSampleTestimonials(env: 'local' | 'staging' | 'production'): boolean {
  return env !== 'production';
}

/** At most this many category tiles; every category is still linked below them. */
export const LANDING_TILES_MAX = 8;

export interface CategoryTile {
  typeKey: string;
  count: number;
  /** Best listing of the category by ranking: its cover is the tile's photo. */
  coverListingId: string;
}

/**
 * Tiles for the categories that have listings in Explore, most listings first (ties by catalog
 * order). `types` are the active types; listings of other types are ignored.
 */
export function categoryTiles(
  types: { key: string; sortOrder: number }[],
  listings: { id: string; typeKey: string; score: number | null }[],
): CategoryTile[] {
  const order = new Map(types.map((t) => [t.key, t.sortOrder]));
  const byType = new Map<string, { count: number; best: { id: string; score: number } }>();
  for (const l of listings) {
    if (!order.has(l.typeKey)) continue;
    const score = l.score ?? Number.NEGATIVE_INFINITY;
    const current = byType.get(l.typeKey);
    if (!current) byType.set(l.typeKey, { count: 1, best: { id: l.id, score } });
    else {
      current.count += 1;
      if (score > current.best.score) current.best = { id: l.id, score };
    }
  }
  return [...byType.entries()]
    .sort(([a, x], [b, y]) => y.count - x.count || order.get(a)! - order.get(b)! || a.localeCompare(b))
    .slice(0, LANDING_TILES_MAX)
    .map(([typeKey, v]) => ({ typeKey, count: v.count, coverListingId: v.best.id }));
}
