import { beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { SupabaseClient } from '@supabase/supabase-js';
import { anonClient, signedIn } from './helpers';
import { db, type Tx } from '@/lib/server/db';
import { createCatalogItem, listCatalog, updateCatalogItem } from '@/lib/server/catalog';
import type { PanelViewer } from '@/lib/server/auth';

// Catalog of listings against dev. Reads are public; writes only through the server, each with
// its audit_log row. The write cases run inside a transaction that is rolled back (audit_log is
// insert-only, so test rows must never commit).
const PERMISSION_DENIED = '42501';
let c1: SupabaseClient;
let actor: PanelViewer;

class Rollback extends Error {}

async function rolledBack<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  let result: T | undefined;
  await db
    .transaction(async (tx) => {
      result = await fn(tx);
      throw new Rollback();
    })
    .catch((err) => {
      if (!(err instanceof Rollback)) throw err;
    });
  return result as T;
}

async function auditRows(tx: Tx, key: string) {
  const { rows } = await tx.execute<{ action: string; reason: string; actor_role: string }>(
    sql`select action, reason, actor_role from public.audit_log where entity_id = ${key} order by id`,
  );
  return rows;
}

beforeAll(async () => {
  ({ client: c1 } = await signedIn('cliente1'));
  const { userId } = await signedIn('soporte1');
  // Writes are checked with requireRole(['admin']) in the action; here the function is called
  // directly with an admin actor (rolled back, nothing stays).
  actor = { id: userId, email: undefined, role: 'admin' };
});

describe('lectura pública del catálogo', () => {
  it('sin sesión y con sesión se leen tipos e incluidos', async () => {
    const anon = await anonClient().from('listing_types').select('key, kind').eq('key', 'rooftop-o-terraza');
    expect(anon.error).toBeNull();
    expect(anon.data).toEqual([{ key: 'rooftop-o-terraza', kind: 'location' }]);
    const features = await c1.from('listing_features').select('key').eq('feature_group', 'equipment');
    expect(features.error).toBeNull();
    expect((features.data ?? []).length).toBeGreaterThan(0);
  });

  it('la lista inicial tiene los 17 tipos aprobados', async () => {
    const { types } = await listCatalog();
    expect(types.filter((x) => x.kind === 'location')).toHaveLength(9);
    expect(types.filter((x) => x.kind === 'service')).toHaveLength(8);
  });
});

describe('el navegador no escribe el catálogo', () => {
  it('ni crear, ni editar, ni borrar', async () => {
    const insert = await c1.from('listing_types').insert({ key: 'hackeo', kind: 'location', name_es: 'x', name_en: 'x' });
    expect(insert.error?.code).toBe(PERMISSION_DENIED);
    const update = await c1.from('listing_types').update({ active: false }).eq('key', 'oficina');
    expect(update.error?.code).toBe(PERMISSION_DENIED);
    const del = await anonClient().from('listing_features').delete().eq('key', 'wi-fi');
    expect(del.error?.code).toBe(PERMISSION_DENIED);
  });
});

describe('gestión desde el panel (admin)', () => {
  const input = { nameEs: 'Bodega industrial', nameEn: 'Industrial warehouse', sortOrder: 85, reason: 'Pedido de Hosts' };

  it('crear guarda la clave del nombre y deja la bitácora en la misma transacción', async () => {
    const out = await rolledBack(async (tx) => {
      const created = await createCatalogItem(actor, { table: 'type', kind: 'location' }, input, tx);
      const { rows } = await tx.execute<{ kind: string; active: boolean }>(
        sql`select kind, active from public.listing_types where key = 'bodega-industrial'`,
      );
      return { created, row: rows[0], audit: await auditRows(tx, 'bodega-industrial') };
    });
    expect(out.created).toEqual({ ok: true, key: 'bodega-industrial' });
    expect(out.row).toEqual({ kind: 'location', active: true });
    expect(out.audit).toEqual([{ action: 'catalog.create', reason: 'Pedido de Hosts', actor_role: 'admin' }]);
  });

  it('las zonas se gestionan igual (15 iniciales, alta con bitácora)', async () => {
    const { zones } = await listCatalog();
    expect(zones).toHaveLength(15);
    const out = await rolledBack(async (tx) => {
      const created = await createCatalogItem(actor, { table: 'zone' }, { ...input, nameEs: 'Hialeah', nameEn: 'Hialeah' }, tx);
      return { created, audit: await auditRows(tx, 'hialeah') };
    });
    expect(out.created).toEqual({ ok: true, key: 'hialeah' });
    expect(out.audit).toHaveLength(1);
  });

  it('un nombre que ya existe no crea otro', async () => {
    const out = await rolledBack((tx) =>
      createCatalogItem(actor, { table: 'type', kind: 'location' }, { ...input, nameEs: 'Oficina' }, tx),
    );
    expect(out).toEqual({ ok: false, error: 'keyTaken' });
  });

  it('desactivar y renombrar no borra, y la clave no cambia', async () => {
    const out = await rolledBack(async (tx) => {
      const updated = await updateCatalogItem(
        actor,
        'feature',
        'wi-fi',
        { nameEs: 'Wi-Fi rápido', nameEn: 'Fast Wi-Fi', sortOrder: 5, reason: 'Prueba', active: false },
        tx,
      );
      const { rows } = await tx.execute<{ name_es: string; active: boolean }>(
        sql`select name_es, active from public.listing_features where key = 'wi-fi'`,
      );
      return { updated, row: rows[0], audit: await auditRows(tx, 'wi-fi') };
    });
    expect(out.updated).toEqual({ ok: true });
    expect(out.row).toEqual({ name_es: 'Wi-Fi rápido', active: false });
    expect(out.audit.at(-1)).toMatchObject({ action: 'catalog.update', reason: 'Prueba' });

    // Rolled back: dev still has the original.
    const { features } = await listCatalog();
    expect(features.find((f) => f.key === 'wi-fi')).toMatchObject({ nameEs: 'Wi-Fi', active: true });
  });

  it('un tipo nuevo recibe la URL de su página en cada idioma, a partir de sus nombres', async () => {
    const row = await rolledBack(async (tx) => {
      await createCatalogItem(actor, { table: 'type', kind: 'location' }, input, tx);
      const { rows } = await tx.execute<{ slug_es: string; slug_en: string; page_title_es: string | null }>(
        sql`select slug_es, slug_en, page_title_es from public.listing_types where key = 'bodega-industrial'`,
      );
      return rows[0];
    });
    expect(row).toEqual({ slug_es: 'bodega-industrial', slug_en: 'industrial-warehouse', page_title_es: null });
  });

  it('una URL que ya usa otro tipo no crea el tipo (slugTaken)', async () => {
    // Key 'lofts-y-estudios' is free, but that is the Spanish URL of 'loft-o-estudio'.
    const out = await rolledBack((tx) =>
      createCatalogItem(actor, { table: 'type', kind: 'location' }, { ...input, nameEs: 'Lofts y estudios' }, tx),
    );
    expect(out).toEqual({ ok: false, error: 'slugTaken' });
  });

  it('editar un tipo cambia los textos de su página, nunca su URL, con antes y después en la bitácora', async () => {
    const out = await rolledBack(async (tx) => {
      const updated = await updateCatalogItem(
        actor,
        'type',
        'oficina',
        {
          nameEs: 'Oficina',
          nameEn: 'Office',
          sortOrder: 80,
          reason: 'Texto de la página',
          active: true,
          page: { pageTitleEs: 'Oficinas para rodar en Miami', pageTitleEn: null, pageIntroEs: 'Intro.', pageIntroEn: null },
        },
        tx,
      );
      const { rows } = await tx.execute<{ slug_es: string; page_title_es: string; page_title_en: string | null }>(
        sql`select slug_es, page_title_es, page_title_en from public.listing_types where key = 'oficina'`,
      );
      const { rows: audit } = await tx.execute<{ data: { before: { pageTitleEs: string }; after: { pageTitleEs: string } } }>(
        sql`select data from public.audit_log where entity_id = 'oficina' order by id desc limit 1`,
      );
      return { updated, row: rows[0], audit: audit[0]?.data };
    });
    expect(out.updated).toEqual({ ok: true });
    expect(out.row).toEqual({ slug_es: 'oficinas', page_title_es: 'Oficinas para rodar en Miami', page_title_en: null });
    expect(out.audit?.before.pageTitleEs).toBe('Oficinas en Miami');
    expect(out.audit?.after.pageTitleEs).toBe('Oficinas para rodar en Miami');
  });

  it('los 17 tipos iniciales tienen URL y textos en los dos idiomas', async () => {
    const { types } = await listCatalog();
    const initial = types.filter((t) => t.key !== 'bodega-industrial');
    expect(initial.length).toBeGreaterThanOrEqual(17);
    for (const t of initial) {
      expect(t.slugEs).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(t.slugEn).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(t.pageTitleEs && t.pageTitleEn && t.pageIntroEs && t.pageIntroEn).toBeTruthy();
    }
  });

  it('editar algo que no existe responde notFound', async () => {
    const out = await rolledBack((tx) =>
      updateCatalogItem(actor, 'type', 'no-existe', { ...input, active: true }, tx),
    );
    expect(out).toEqual({ ok: false, error: 'notFound' });
  });
});
