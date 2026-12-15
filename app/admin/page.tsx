import Link from 'next/link';
import { getTranslations } from 'next-intl/server';
import { requireRole } from '@/lib/server/auth';
import { countBlockedQueue } from '@/lib/server/chat';

export default async function AdminHome() {
  const viewer = await requireRole(['admin', 'soporte', 'finanzas']);
  const t = await getTranslations('Admin');
  // Blocked messages: admin and soporte only (alcance 197).
  const blocked = viewer.role === 'finanzas' ? null : await countBlockedQueue();
  return (
    <div className="grid gap-6">
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('home.title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('home.intro', { role: t(`roles.${viewer.role}`) })}</p>
      </header>
      <ul className="grid gap-4 tablet:grid-cols-2">
        <li>
          <Link href="/admin/review" className="grid gap-1 rounded-lg border bg-card p-5 hover:bg-secondary/40">
            <span className="font-semibold">{t('home.review.title')}</span>
            <span className="text-sm text-muted-foreground">{t('home.review.body')}</span>
          </Link>
        </li>
        <li>
          <Link href="/admin/catalog" className="grid gap-1 rounded-lg border bg-card p-5 hover:bg-secondary/40">
            <span className="font-semibold">{t('home.catalog.title')}</span>
            <span className="text-sm text-muted-foreground">{t('home.catalog.body')}</span>
          </Link>
        </li>
        {blocked !== null && (
          <li>
            <Link href="/admin/messages" className="grid gap-1 rounded-lg border bg-card p-5 hover:bg-secondary/40">
              <span className="font-semibold">{t('home.messages.title')}</span>
              <span className="text-sm text-muted-foreground">{t('home.messages.body')}</span>
              <span className="text-sm font-medium">{t('home.messages.count', { count: blocked })}</span>
            </Link>
          </li>
        )}
      </ul>
    </div>
  );
}
