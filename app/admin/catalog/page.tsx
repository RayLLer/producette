import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/lib/server/auth';
import { listCatalog } from '@/lib/server/catalog';
import { CatalogItemForm, type CatalogFormTarget } from './catalog-item-form';

export const metadata: Metadata = { title: 'Catálogo · Panel · Producette' };

interface Row {
  key: string;
  nameEs: string;
  nameEn: string;
  sortOrder: number;
  active: boolean;
  appliesTo?: 'location' | 'service' | 'both';
  /** Types only: category page URLs and texts. */
  slugs?: { es: string; en: string };
  page?: { pageTitleEs: string | null; pageTitleEn: string | null; pageIntroEs: string | null; pageIntroEn: string | null };
  target: CatalogFormTarget;
}

// Catalog of listings, zones and production types (decisions of 2026-12-01 and 2026-12-15). Everyone in the panel sees it; only the admin
// role edits it, with a reason that goes to the audit log.
export default async function CatalogPage() {
  const viewer = await requireRole(['admin', 'soporte', 'finanzas']);
  const canEdit = viewer.role === 'admin';
  const [t, { types, features, zones, productionTypes }] = await Promise.all([getTranslations('Admin.catalog'), listCatalog()]);

  const typeRows = (kind: 'location' | 'service'): Row[] =>
    types
      .filter((x) => x.kind === kind)
      .map((x) => ({
        key: x.key,
        nameEs: x.nameEs,
        nameEn: x.nameEn,
        sortOrder: x.sortOrder,
        active: x.active,
        slugs: { es: x.slugEs, en: x.slugEn },
        page: { pageTitleEs: x.pageTitleEs, pageTitleEn: x.pageTitleEn, pageIntroEs: x.pageIntroEs, pageIntroEn: x.pageIntroEn },
        target: { target: 'type', kind },
      }));
  const featureRows = (group: 'amenity' | 'equipment'): Row[] =>
    features
      .filter((x) => x.group === group)
      .map((x) => ({ ...x, target: { target: 'feature', group, appliesTo: x.appliesTo } }));

  const sections: { id: string; title: string; rows: Row[]; newTarget: CatalogFormTarget }[] = [
    { id: 'location-types', title: t('sections.locationTypes'), rows: typeRows('location'), newTarget: { target: 'type', kind: 'location' } },
    { id: 'service-types', title: t('sections.serviceTypes'), rows: typeRows('service'), newTarget: { target: 'type', kind: 'service' } },
    { id: 'amenities', title: t('sections.amenities'), rows: featureRows('amenity'), newTarget: { target: 'feature', group: 'amenity', appliesTo: 'both' } },
    { id: 'equipment', title: t('sections.equipment'), rows: featureRows('equipment'), newTarget: { target: 'feature', group: 'equipment', appliesTo: 'both' } },
    { id: 'zones', title: t('sections.zones'), rows: zones.map((z) => ({ ...z, target: { target: 'zone' } })), newTarget: { target: 'zone' } },
    {
      id: 'production-types',
      title: t('sections.productionTypes'),
      rows: productionTypes.map((p) => ({ ...p, target: { target: 'production' } })),
      newTarget: { target: 'production' },
    },
  ];

  return (
    <div className="grid gap-8">
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{t('intro')}</p>
        {!canEdit && <p className="mt-2 text-sm font-medium">{t('readOnly')}</p>}
      </header>

      {sections.map((section) => (
        <section key={section.id} aria-labelledby={`${section.id}-title`} className="grid gap-3">
          <h2 id={`${section.id}-title`} className="text-lg font-semibold">
            {section.title}
          </h2>
          {section.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('empty')}</p>
          ) : (
            <ul className="divide-y rounded-lg border bg-card">
              {section.rows.map((row) => (
                <li key={row.key} className="px-4 py-3">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className={row.active ? 'font-medium' : 'font-medium text-muted-foreground line-through'}>
                      {row.nameEs}
                    </span>
                    <span className="text-sm text-muted-foreground">{row.nameEn}</span>
                    {row.appliesTo && (
                      <span className="text-xs text-muted-foreground">
                        {t('appliesTo.label')}: {t(`appliesTo.${row.appliesTo}`)}
                      </span>
                    )}
                    <span className="ml-auto text-xs text-muted-foreground">
                      {t('order', { n: row.sortOrder })} · {row.active ? t('active') : t('inactive')}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">{t('key', { key: row.key })}</p>
                  {row.slugs && (
                    <p className="break-all text-xs text-muted-foreground">
                      {t('pageUrls', { es: `/es/miami/${row.slugs.es}`, en: `/en/miami/${row.slugs.en}` })}
                    </p>
                  )}
                  {canEdit && (
                    <details className="mt-1">
                      <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium underline-offset-4 hover:underline">
                        {t('edit')}
                      </summary>
                      <CatalogItemForm target={row.target} item={row} />
                    </details>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canEdit && (
            <details className="rounded-lg border border-dashed px-4">
              <summary className="inline-flex min-h-11 cursor-pointer items-center text-sm font-medium">
                {t('add')}: {section.title.toLowerCase()}
              </summary>
              <CatalogItemForm target={section.newTarget} />
            </details>
          )}
        </section>
      ))}
    </div>
  );
}
