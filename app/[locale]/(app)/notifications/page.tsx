import type { Metadata } from 'next';
import { getFormatter, getTranslations, setRequestLocale } from 'next-intl/server';
import { cn } from '@/lib/utils';
import { isNotificationKind } from '@/lib/domain/notifications';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { listMyNotifications } from '@/lib/server/notifications';
import { markAllRead, openNotification } from './actions';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'Notifications.meta' });
  return { title: t('title'), robots: { index: false, follow: false } };
}

// Notifications center (alcance 176-178). Common page: it does not change the active mode.
export default async function NotificationsPage({ params }: Props) {
  const { locale } = await params;
  setRequestLocale(locale);
  const viewer = await requireOnboardedUser();
  const t = await getTranslations('Notifications');
  const format = await getFormatter();
  const items = (await listMyNotifications(viewer)).filter((n) => isNotificationKind(n.kind));
  const hasUnread = items.some((n) => !n.read);

  return (
    <main className="mx-auto max-w-3xl px-4 py-8 tablet:px-6 desktop:py-12">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold tablet:text-3xl">{t('title')}</h1>
        {hasUnread && (
          <form action={markAllRead}>
            <button type="submit" className="inline-flex h-11 items-center rounded-md border bg-card px-4 text-sm font-medium">
              {t('markAllRead')}
            </button>
          </form>
        )}
      </header>

      {items.length === 0 ? (
        <p className="mt-8 rounded-lg border bg-card p-6 text-sm text-muted-foreground">{t('empty')}</p>
      ) : (
        <ul className="mt-6 divide-y rounded-lg border bg-card">
          {items.map((n) => (
            <li key={n.id}>
              <form action={openNotification}>
                <input type="hidden" name="id" value={n.id} />
                <button
                  type="submit"
                  className={cn('flex w-full gap-3 p-4 text-left hover:bg-muted/50', !n.read && 'bg-background')}
                >
                  <span
                    aria-hidden="true"
                    className={cn('mt-2 size-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-foreground')}
                  />
                  <span className="min-w-0 flex-1">
                    <span className={cn('block', !n.read && 'font-semibold')}>
                      {t(`kinds.${n.kind}.title` as 'kinds.test.title', n.params)}
                      {!n.read && <span className="sr-only"> · {t('unread')}</span>}
                    </span>
                    <span className="mt-0.5 block text-sm text-muted-foreground">
                      {t(`kinds.${n.kind}.body` as 'kinds.test.body', n.params)}
                    </span>
                    <time dateTime={n.createdAt} className="mt-1 block text-xs text-muted-foreground">
                      {format.dateTime(new Date(n.createdAt), { dateStyle: 'medium', timeStyle: 'short' })}
                    </time>
                  </span>
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
