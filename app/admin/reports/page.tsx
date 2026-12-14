import type { Metadata } from 'next';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { requireRole } from '@/lib/server/auth';
import { listReportQueue } from '@/lib/server/listing-reports';

export const metadata: Metadata = { title: 'Reportes · Panel · Producette' };

// "No coincide con las fotos" (N5 3c): listings with open reports, the oldest report first.
// Everyone in the panel sees it; admin and soporte decide (decision of 2026-12-14).
export default async function ReportQueuePage() {
  await requireRole(['admin', 'soporte', 'finanzas']);
  const [t, format, queue] = await Promise.all([getTranslations('Admin.reports'), getFormatter(), listReportQueue()]);

  return (
    <div className="grid gap-8">
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('intro')}</p>
      </header>

      <section aria-labelledby="open-title" className="grid gap-3">
        <h2 id="open-title" className="text-lg font-semibold">
          {t('openTitle', { count: queue.length })}
        </h2>
        {queue.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('empty')}</p>
        ) : (
          <ul className="divide-y rounded-lg border bg-card">
            {queue.map((item) => (
              <li key={item.listingId}>
                <Link href={`/admin/reports/${item.listingId}`} className="grid gap-1 px-4 py-3 hover:bg-secondary/40">
                  {/* The title as the Host wrote it (CLAUDE.md: original language). */}
                  <span className="font-medium">{item.title}</span>
                  <span className="text-sm text-muted-foreground">
                    {item.hostName ?? t('noName')} · {t('reportCount', { count: item.openReports })} ·{' '}
                    {t('since', { date: format.dateTime(new Date(item.firstReportedAt), { dateStyle: 'medium', timeStyle: 'short' }) })}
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
