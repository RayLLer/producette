/**
 * Listing photos (N3, part 3; CLAUDE.md → Privacidad). The browser uploads the original to the
 * private bucket photo-uploads at a path the server issued; the server processes it with sharp
 * (no EXIF or GPS, three widths in WebP), publishes the variants in listing-photos and deletes
 * the original. Minimum per listing: MIN_PHOTOS in listings.ts (5, decision of 2026-12-01).
 */

export const PHOTO_WIDTHS = [400, 800, 1600] as const;
export type PhotoWidth = (typeof PHOTO_WIDTHS)[number];

/** Upper limit per listing: enough for a good gallery, bounded storage. */
export const MAX_PHOTOS = 20;

/** Bucket limit of photo-uploads (migration 20261125125315). */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
export const ACCEPTED_UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'] as const;

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

export function uploadPath(listingId: string, photoId: string): string {
  return `${listingId}/${photoId}`;
}

/** The path must be exactly <listingId>/<uuid>: the one the server issued for this listing. */
export function isUploadPathFor(listingId: string, path: string): boolean {
  return new RegExp(`^${listingId}/${UUID}$`, 'i').test(path);
}

/** Public variant in listing-photos. */
export function photoVariantPath(listingId: string, photoId: string, width: PhotoWidth): string {
  return `${listingId}/${photoId}-${width}.webp`;
}

/** What the browser declares; the real type is checked by sharp when processing. */
export function isAcceptedUpload(contentType: string, size: number): boolean {
  return (ACCEPTED_UPLOAD_TYPES as readonly string[]).includes(contentType) && size > 0 && size <= MAX_UPLOAD_BYTES;
}

/** New order after moving one photo up (-1) or down (+1). The first photo is the cover. */
export function movePhoto(ids: readonly string[], id: string, direction: -1 | 1): string[] {
  const from = ids.indexOf(id);
  const to = from + direction;
  if (from === -1 || to < 0 || to >= ids.length) return [...ids];
  const next = [...ids];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}
