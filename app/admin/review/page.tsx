import type { Metadata } from 'next';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { requireRole } from '@/lib/server/auth';
import { listReviewQueue } from '@/lib/server/listing-review';
import { listRevisionQueue } from '@/lib/server/listing-revisions';
import { listCatalog } from '@/lib/server/catalog';

export const metadata: Metadata = { title: 'Revisión · Panel · Producette' };

// Review queue (N3): new listings sent by their Hosts and changes to published listings, oldest
// first. Everyone in the panel sees it; admin and soporte decide (decision of 2026-12-13).
export default async function ReviewQueuePage() {
  await requireRole(['admin', 'soporte', 'finanzas']);
  const [t, format, queue, changes, { types }] = await Promise.all([
    getTranslations('Admin.review'),
    getFormatter(),
    listReviewQueue(),
    listRevisionQueue(),
    listCatalog(),
  ]);
  const typeName = new Map(types.map((x) => [x.key, x.nameEs]));
  const sent = (d: string | null) => (d ? ` · ${t('sentOn', { date: format.dateTime(new Date(d), { dateStyle: 'medium', timeStyle: 'short' }) })}` : '');

  return (
    <div className="grid gap-8">
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('intro')}</p>
      </header>

      <section aria-labelledby="new-title" className="grid gap-3">
        <h2 id="new-title" className="text-lg font-semibold">
          {t('newListings', { count: queue.length })}
        </h2>
        {queue.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {queue.map((item) => (
              <li key={item.id}>
                <Link href={`/admin/review/${item.id}`} className="grid gap-1 px-4 py-3 hover:bg-secondary/40">
                  {/* The title as the Host wrote it (CLAUDE.md: original language). */}
                  <span className="font-medium">{item.title}</span>
                  <span className="text-sm text-muted-foreground">
                    {t(`kind.${item.kind}`)} · {typeName.get(item.typeKey) ?? item.typeKey} · {item.hostName ?? t('noName')}
                    {sent(item.submittedAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="changes-title" className="grid gap-3">
        <h2 id="changes-title" className="text-lg font-semibold">
          {t('changesTitle', { count: changes.length })}
        </h2>
        {changes.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('changesEmpty')}</p>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {changes.map((item) => (
              <li key={item.revisionId}>
                <Link href={`/admin/review/changes/${item.revisionId}`} className="grid gap-1 px-4 py-3 hover:bg-secondary/40">
                  <span className="font-medium">{item.title}</span>
                  <span className="text-sm text-muted-foreground">
                    {item.hostName ?? t('noName')}
                    {sent(item.submittedAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
