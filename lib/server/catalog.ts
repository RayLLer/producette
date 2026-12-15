import 'server-only';
import { asc, eq } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import { listingFeatures, listingTypes, listingZones, productionTypes } from '@/lib/server/db/generated/schema';
import { logAudit, type PanelViewer } from '@/lib/server/auth';
import {
  catalogKey,
  categorySlug,
  type CatalogItemInput,
  type CategoryPageInput,
  type FeatureAppliesTo,
  type FeatureGroup,
  type ListingKind,
} from '@/lib/domain/catalog';

export interface CatalogType {
  key: string;
  kind: ListingKind;
  nameEs: string;
  nameEn: string;
  sortOrder: number;
  active: boolean;
  /** Category page (N5): URL per language and optional texts (null = generic). */
  slugEs: string;
  slugEn: string;
  pageTitleEs: string | null;
  pageTitleEn: string | null;
  pageIntroEs: string | null;
  pageIntroEn: string | null;
}

export interface CatalogZone {
  key: string;
  nameEs: string;
  nameEn: string;
  sortOrder: number;
  active: boolean;
}

export interface CatalogFeature {
  key: string;
  group: FeatureGroup;
  appliesTo: FeatureAppliesTo;
  nameEs: string;
  nameEn: string;
  sortOrder: number;
  active: boolean;
}

/** Production types of a request (N6) have the same shape as zones. */
export type CatalogProductionType = CatalogZone;

/** Whole catalog, active and inactive, in display order (panel and listing pages). */
export async function listCatalog(): Promise<{
  types: CatalogType[];
  features: CatalogFeature[];
  zones: CatalogZone[];
  productionTypes: CatalogProductionType[];
}> {
  const [types, features, zones, production] = await Promise.all([
    db
      .select({
        key: listingTypes.key,
        kind: listingTypes.kind,
        nameEs: listingTypes.nameEs,
        nameEn: listingTypes.nameEn,
        sortOrder: listingTypes.sortOrder,
        active: listingTypes.active,
        slugEs: listingTypes.slugEs,
        slugEn: listingTypes.slugEn,
        pageTitleEs: listingTypes.pageTitleEs,
        pageTitleEn: listingTypes.pageTitleEn,
        pageIntroEs: listingTypes.pageIntroEs,
        pageIntroEn: listingTypes.pageIntroEn,
      })
      .from(listingTypes)
      .orderBy(asc(listingTypes.kind), asc(listingTypes.sortOrder), asc(listingTypes.nameEs)),
    db
      .select({
        key: listingFeatures.key,
        group: listingFeatures.featureGroup,
        appliesTo: listingFeatures.appliesTo,
        nameEs: listingFeatures.nameEs,
        nameEn: listingFeatures.nameEn,
        sortOrder: listingFeatures.sortOrder,
        active: listingFeatures.active,
      })
      .from(listingFeatures)
      .orderBy(asc(listingFeatures.featureGroup), asc(listingFeatures.sortOrder), asc(listingFeatures.nameEs)),
    db
      .select({
        key: listingZones.key,
        nameEs: listingZones.nameEs,
        nameEn: listingZones.nameEn,
        sortOrder: listingZones.sortOrder,
        active: listingZones.active,
      })
      .from(listingZones)
      .orderBy(asc(listingZones.sortOrder), asc(listingZones.nameEs)),
    db
      .select({
        key: productionTypes.key,
        nameEs: productionTypes.nameEs,
        nameEn: productionTypes.nameEn,
        sortOrder: productionTypes.sortOrder,
        active: productionTypes.active,
      })
      .from(productionTypes)
      .orderBy(asc(productionTypes.sortOrder), asc(productionTypes.nameEs)),
  ]);
  return {
    types: types as CatalogType[],
    features: features as CatalogFeature[],
    zones,
    productionTypes: production,
  };
}

export type CatalogTarget =
  | { table: 'type'; kind: ListingKind }
  | { table: 'feature'; group: FeatureGroup; appliesTo: FeatureAppliesTo }
  | { table: 'zone' }
  | { table: 'production' };

export type CatalogTable = CatalogTarget['table'];
const ENTITY: Record<CatalogTable, string> = {
  type: 'listing_type',
  feature: 'listing_feature',
  zone: 'listing_zone',
  production: 'production_type',
};

export type CatalogWriteError = 'keyInvalid' | 'keyTaken' | 'slugTaken' | 'notFound';

/**
 * New type, feature or zone (admin only, checked by the caller with requireRole). The key comes from
 * the Spanish name and never changes afterwards; a type also gets the URL of its category page in
 * each language from its names (never changes either). Audit log in the same transaction.
 */
export async function createCatalogItem(
  actor: PanelViewer,
  target: CatalogTarget,
  input: CatalogItemInput,
  conn: typeof db | Tx = db, // tests pass an outer transaction to roll everything back
): Promise<{ ok: true; key: string } | { ok: false; error: CatalogWriteError }> {
  const key = catalogKey(input.nameEs);
  if (!key) return { ok: false, error: 'keyInvalid' };
  const values = { key, nameEs: input.nameEs, nameEn: input.nameEn, sortOrder: input.sortOrder };

  return conn.transaction(async (tx) => {
    const inserted =
      target.table === 'type'
        ? await tx
            .insert(listingTypes)
            .values({
              ...values,
              kind: target.kind,
              slugEs: categorySlug(input.nameEs, key),
              slugEn: categorySlug(input.nameEn, key),
            })
            .onConflictDoNothing()
            .returning({ key: listingTypes.key, slugEs: listingTypes.slugEs, slugEn: listingTypes.slugEn })
        : target.table === 'feature'
          ? await tx
              .insert(listingFeatures)
              .values({ ...values, featureGroup: target.group, appliesTo: target.appliesTo })
              .onConflictDoNothing()
              .returning({ key: listingFeatures.key })
          : target.table === 'zone'
            ? await tx.insert(listingZones).values(values).onConflictDoNothing().returning({ key: listingZones.key })
            : await tx.insert(productionTypes).values(values).onConflictDoNothing().returning({ key: productionTypes.key });
    if (inserted.length === 0) {
      // A type has three unique columns: tell the admin whether the name or a URL is the problem.
      if (target.table === 'type') {
        const [same] = await tx.select({ key: listingTypes.key }).from(listingTypes).where(eq(listingTypes.key, key));
        if (!same) return { ok: false as const, error: 'slugTaken' as const };
      }
      return { ok: false as const, error: 'keyTaken' as const };
    }

    await logAudit(tx, {
      actor,
      action: 'catalog.create',
      entityType: ENTITY[target.table],
      entityId: key,
      reason: input.reason,
      data: { after: { ...inserted[0], ...values, ...target } },
    });
    return { ok: true as const, key };
  });
}

/**
 * Renames, reorders, activates or deactivates an item; for a type, also the texts of its category
 * page (`page`). Never deletes (listings keep it) and never changes the key or the URLs.
 */
export async function updateCatalogItem(
  actor: PanelViewer,
  table: CatalogTable,
  key: string,
  input: CatalogItemInput & { active: boolean; page?: CategoryPageInput },
  conn: typeof db | Tx = db,
): Promise<{ ok: true } | { ok: false; error: CatalogWriteError }> {
  const base = { nameEs: input.nameEs, nameEn: input.nameEn, sortOrder: input.sortOrder, active: input.active };

  return conn.transaction(async (tx) => {
    if (table === 'type') {
      const [before] = await tx
        .select({
          ...pick(listingTypes),
          pageTitleEs: listingTypes.pageTitleEs,
          pageTitleEn: listingTypes.pageTitleEn,
          pageIntroEs: listingTypes.pageIntroEs,
          pageIntroEn: listingTypes.pageIntroEn,
        })
        .from(listingTypes)
        .where(eq(listingTypes.key, key))
        .for('update');
      if (!before) return { ok: false as const, error: 'notFound' as const };
      const changes = { ...base, ...(input.page ?? {}) };
      await tx.update(listingTypes).set(changes).where(eq(listingTypes.key, key));
      await logAudit(tx, {
        actor,
        action: 'catalog.update',
        entityType: ENTITY[table],
        entityId: key,
        reason: input.reason,
        data: { before, after: changes },
      });
      return { ok: true as const };
    }

    const changes = base;
    const t = table === 'feature' ? listingFeatures : table === 'zone' ? listingZones : productionTypes;
    const [before] = await tx.select(pick(t)).from(t).where(eq(t.key, key)).for('update');
    if (!before) return { ok: false as const, error: 'notFound' as const };

    await tx.update(t).set(changes).where(eq(t.key, key));
    await logAudit(tx, {
      actor,
      action: 'catalog.update',
      entityType: ENTITY[table],
      entityId: key,
      reason: input.reason,
      data: { before, after: changes },
    });
    return { ok: true as const };
  });
}

function pick(t: typeof listingTypes | typeof listingFeatures | typeof listingZones | typeof productionTypes) {
  return { nameEs: t.nameEs, nameEn: t.nameEn, sortOrder: t.sortOrder, active: t.active };
}
