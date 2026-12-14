import { z } from 'zod';
import { slugify } from './public-listing';

/**
 * Catalog of listings (decision of 2026-12-01): types of location and service, and the fixed
 * options of "servicios incluidos" and "equipo incluido". The admin manages them from the panel;
 * each item has a stable key (used in URLs and filters) that never changes after creation.
 * Deactivating hides an item from new listings and filters but never removes it from listings
 * that already use it.
 */

export const LISTING_KINDS = ['location', 'service'] as const;
export type ListingKind = (typeof LISTING_KINDS)[number];

export const FEATURE_GROUPS = ['amenity', 'equipment'] as const; // incluidos / equipo
export type FeatureGroup = (typeof FEATURE_GROUPS)[number];

export const FEATURE_APPLIES_TO = ['location', 'service', 'both'] as const;
export type FeatureAppliesTo = (typeof FEATURE_APPLIES_TO)[number];

const KEY_MAX = 40;
export const CATALOG_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Key from the Spanish name: lowercase ASCII, words joined by hyphens, at most 40 chars. */
export function catalogKey(nameEs: string): string {
  return nameEs
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, KEY_MAX)
    .replace(/-+$/g, '');
}

const Name = z.string().trim().min(1, { error: 'nameRequired' }).max(60, { error: 'nameTooLong' });

/** Names, order and the reason the admin gives (audit_log). Shared by create and edit. */
export const CatalogItemInput = z.object({
  nameEs: Name,
  nameEn: Name,
  sortOrder: z
    .string()
    .trim()
    .transform((v) => (v === '' ? 0 : Number(v)))
    .pipe(z.number({ error: 'sortInvalid' }).int({ error: 'sortInvalid' }).min(0, { error: 'sortInvalid' }).max(9999, { error: 'sortInvalid' })),
  reason: z.string().trim().min(1, { error: 'reasonRequired' }).max(500, { error: 'reasonTooLong' }),
});
export type CatalogItemInput = z.infer<typeof CatalogItemInput>;

/**
 * URL of a type's category page in one language (/es/miami/<slug_es>, /en/miami/<slug_en>; N5),
 * from its name in that language. Like the key, it never changes after creation. A name without
 * letters or digits falls back to the key.
 */
export function categorySlug(name: string, key: string): string {
  return slugify(name) || key;
}

const pageText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { error: 'pageTextTooLong' })
    .optional()
    .transform((v) => (v ? v : null));

/** Title and intro of a category page per language; empty means the generic text. */
export const CategoryPageInput = z.object({
  pageTitleEs: pageText(80),
  pageTitleEn: pageText(80),
  pageIntroEs: pageText(400),
  pageIntroEn: pageText(400),
});
export type CategoryPageInput = z.infer<typeof CategoryPageInput>;
