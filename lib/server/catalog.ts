import 'server-only';
import { asc, eq } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import { listingFeatures, listingTypes } from '@/lib/server/db/generated/schema';
import { logAudit, type PanelViewer } from '@/lib/server/auth';
import {
  catalogKey,
  type CatalogItemInput,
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

/** Whole catalog, active and inactive, in display order (panel and listing pages). */
export async function listCatalog(): Promise<{ types: CatalogType[]; features: CatalogFeature[] }> {
  const [types, features] = await Promise.all([
    db
      .select({
        key: listingTypes.key,
        kind: listingTypes.kind,
        nameEs: listingTypes.nameEs,
        nameEn: listingTypes.nameEn,
        sortOrder: listingTypes.sortOrder,
        active: listingTypes.active,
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
  ]);
  return {
    types: types as CatalogType[],
    features: features as CatalogFeature[],
  };
}

export type CatalogTarget =
  | { table: 'type'; kind: ListingKind }
  | { table: 'feature'; group: FeatureGroup; appliesTo: FeatureAppliesTo };

export type CatalogWriteError = 'keyInvalid' | 'keyTaken' | 'notFound';

/**
 * New type or feature (admin only, checked by the caller with requireRole). The key comes from
 * the Spanish name and never changes afterwards. Audit log in the same transaction.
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
            .values({ ...values, kind: target.kind })
            .onConflictDoNothing()
            .returning({ key: listingTypes.key })
        : await tx
            .insert(listingFeatures)
            .values({ ...values, featureGroup: target.group, appliesTo: target.appliesTo })
            .onConflictDoNothing()
            .returning({ key: listingFeatures.key });
    if (inserted.length === 0) return { ok: false as const, error: 'keyTaken' as const };

    await logAudit(tx, {
      actor,
      action: 'catalog.create',
      entityType: target.table === 'type' ? 'listing_type' : 'listing_feature',
      entityId: key,
      reason: input.reason,
      data: { after: { ...values, ...target } },
    });
    return { ok: true as const, key };
  });
}

/** Renames, reorders, activates or deactivates an item. Never deletes (listings keep it). */
export async function updateCatalogItem(
  actor: PanelViewer,
  table: 'type' | 'feature',
  key: string,
  input: CatalogItemInput & { active: boolean },
  conn: typeof db | Tx = db,
): Promise<{ ok: true } | { ok: false; error: CatalogWriteError }> {
  const changes = { nameEs: input.nameEs, nameEn: input.nameEn, sortOrder: input.sortOrder, active: input.active };

  return conn.transaction(async (tx) => {
    const t = table === 'type' ? listingTypes : listingFeatures;
    const [before] = await tx
      .select({ nameEs: t.nameEs, nameEn: t.nameEn, sortOrder: t.sortOrder, active: t.active })
      .from(t)
      .where(eq(t.key, key))
      .for('update');
    if (!before) return { ok: false as const, error: 'notFound' as const };

    await tx.update(t).set(changes).where(eq(t.key, key));
    await logAudit(tx, {
      actor,
      action: 'catalog.update',
      entityType: table === 'type' ? 'listing_type' : 'listing_feature',
      entityId: key,
      reason: input.reason,
      data: { before, after: changes },
    });
    return { ok: true as const };
  });
}
