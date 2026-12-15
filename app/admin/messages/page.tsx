import type { Metadata } from 'next';
import Link from 'next/link';
import { getFormatter, getTranslations } from 'next-intl/server';
import { requireRole } from '@/lib/server/auth';
import { listBlockedQueue } from '@/lib/server/chat';

export const metadata: Metadata = { title: 'Mensajes bloqueados · Panel · Producette' };

// "Mensajes bloqueados" (N6 2a; alcance 102 and 190; decision of 2026-12-15): conversations with
// more than 3 blocks and some not reviewed, the oldest unreviewed block first. Admin and soporte
// (alcance 197); finanzas doesn't see chat content.
export default async function BlockedQueuePage() {
  await requireRole(['admin', 'soporte']);
  const [t, format, queue] = await Promise.all([getTranslations('Admin.blocked'), getFormatter(), listBlockedQueue()]);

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
              <li key={item.conversationId}>
                <Link href={`/admin/messages/${item.conversationId}`} className="grid gap-1 px-4 py-3 hover:bg-secondary/40">
                  <span className="font-medium">{t('pair', { client: item.clientName ?? t('noName'), host: item.hostName ?? t('noName') })}</span>
                  <span className="text-sm text-muted-foreground">
                    {t('blockCount', { count: item.blocks })} · {t('unreviewed', { count: item.unreviewed })} ·{' '}
                    {t('last', { date: format.dateTime(new Date(item.lastBlockAt), { dateStyle: 'medium', timeStyle: 'short' }) })}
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
