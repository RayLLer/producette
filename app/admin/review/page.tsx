import type { Metadata } from 'next';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { requireRole } from '@/lib/server/auth';
import { listReviewQueue } from '@/lib/server/listing-review';
import { listCatalog } from '@/lib/server/catalog';

export const metadata: Metadata = { title: 'Revisión · Panel · Producette' };

// Review queue (N3): listings sent by their Hosts, oldest first. Everyone in the panel sees it;
// admin and soporte decide (decision of 2026-12-13).
export default async function ReviewQueuePage() {
  await requireRole(['admin', 'soporte', 'finanzas']);
  const [t, format, queue, { types }] = await Promise.all([
    getTranslations('Admin.review'),
    getFormatter(),
    listReviewQueue(),
    listCatalog(),
  ]);
  const typeName = new Map(types.map((x) => [x.key, x.nameEs]));

  return (
    <div className="grid gap-6">
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('intro')}</p>
      </header>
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
                  {item.submittedAt && ` · ${t('sentOn', { date: format.dateTime(new Date(item.submittedAt), { dateStyle: 'medium', timeStyle: 'short' }) })}`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
