'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/server/auth';
import { createCatalogItem, updateCatalogItem, type CatalogTarget } from '@/lib/server/catalog';
import {
  CATALOG_KEY,
  CatalogItemInput,
  CategoryPageInput,
  FEATURE_APPLIES_TO,
  FEATURE_GROUPS,
  LISTING_KINDS,
  catalogKey,
} from '@/lib/domain/catalog';

type FieldName = 'nameEs' | 'nameEn' | 'sortOrder' | 'reason' | PageField;
type PageField = 'pageTitleEs' | 'pageTitleEn' | 'pageIntroEs' | 'pageIntroEn';
const FIELDS = ['nameEs', 'nameEn', 'sortOrder', 'reason', 'pageTitleEs', 'pageTitleEn', 'pageIntroEs', 'pageIntroEn'] as const;

export type CatalogFormResult =
  | { ok: true }
  | {
      ok: false;
      fieldErrors?: Partial<Record<FieldName, string>>;
      formError?: 'keyInvalid' | 'keyTaken' | 'slugTaken' | 'notFound' | 'generic';
      key?: string;
    };

// Which list the form writes to. Errors are keys of messages → Admin.catalog.errors.
const Target = z.discriminatedUnion('target', [
  z.object({ target: z.literal('type'), kind: z.enum(LISTING_KINDS) }),
  z.object({ target: z.literal('feature'), group: z.enum(FEATURE_GROUPS), appliesTo: z.enum(FEATURE_APPLIES_TO) }),
  z.object({ target: z.literal('zone') }),
  z.object({ target: z.literal('production') }),
]);
const Mode = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('create') }),
  z.object({ mode: z.literal('update'), key: z.string().regex(CATALOG_KEY).max(40), active: z.literal('on').optional() }),
]);

function firstErrors(error: z.ZodError): Partial<Record<FieldName, string>> {
  const flat = z.flattenError(error).fieldErrors as Record<string, string[] | undefined>;
  const out: Partial<Record<FieldName, string>> = {};
  for (const name of FIELDS) {
    const first = flat[name]?.[0];
    if (first) out[name] = first;
  }
  return out;
}

/** Creates or edits a catalog item. Only the admin role; reason and audit_log required. */
export async function saveCatalogItem(_prev: CatalogFormResult | null, formData: FormData): Promise<CatalogFormResult> {
  const actor = await requireRole(['admin']); // 1. authentication + role
  const raw = Object.fromEntries(formData);
  const target = Target.safeParse(raw); // 2. validation
  const mode = Mode.safeParse(raw);
  if (!target.success || !mode.success) return { ok: false, formError: 'generic' };
  const input = CatalogItemInput.safeParse(raw);
  // Types also carry the texts of their category page (edit form only).
  const page = target.data.target === 'type' && mode.data.mode === 'update' ? CategoryPageInput.safeParse(raw) : null;
  if (!input.success || (page && !page.success)) {
    return {
      ok: false,
      fieldErrors: {
        ...(input.success ? {} : firstErrors(input.error)),
        ...(page && !page.success ? firstErrors(page.error) : {}),
      },
    };
  }

  try {
    if (mode.data.mode === 'create') {
      const where: CatalogTarget =
        target.data.target === 'type'
          ? { table: 'type', kind: target.data.kind }
          : target.data.target === 'feature'
            ? { table: 'feature', group: target.data.group, appliesTo: target.data.appliesTo }
            : { table: target.data.target };
      const result = await createCatalogItem(actor, where, input.data);
      if (!result.ok) return { ok: false, formError: result.error, key: catalogKey(input.data.nameEs) };
    } else {
      // 3. the item is addressed by its key; the server checks it exists inside the transaction
      const result = await updateCatalogItem(actor, target.data.target, mode.data.key, {
        ...input.data,
        active: mode.data.active === 'on',
        page: page?.success ? page.data : undefined,
      });
      if (!result.ok) return { ok: false, formError: result.error };
    }
  } catch {
    console.error('[admin] could not save catalog item');
    return { ok: false, formError: 'generic' };
  }
  revalidatePath('/admin/catalog');
  return { ok: true };
}
