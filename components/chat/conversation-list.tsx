import { getFormatter, getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import type { Viewer } from '@/lib/server/auth';
import { listConversations, type ChatSide } from '@/lib/server/chat';

/** The inbox of one mode (N6 part 2a): one row per conversation, the most recent first, with unread counts. */
export async function ConversationList({ viewer, side }: { viewer: Viewer; side: ChatSide }) {
  const [t, format, conversations] = await Promise.all([getTranslations('Chat'), getFormatter(), listConversations(viewer, side)]);
  const base = side === 'client' ? '/account' : '/host';

  return (
    <div className="grid gap-6">
      <header>
        <h1 className="text-2xl font-bold tablet:text-3xl">{t(`${side}.title`)}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t(`${side}.intro`)}</p>
      </header>

      {conversations.length === 0 ? (
        <div className="grid gap-3 rounded-lg border bg-card p-5 text-sm">
          <p>{t(`${side}.empty`)}</p>
          {side === 'client' && (
            <Link href="/explore" className="font-medium underline underline-offset-4">
              {t('client.explore')}
            </Link>
          )}
        </div>
      ) : (
        <ul className="divide-y rounded-lg border bg-card">
          {conversations.map((c) => {
            // A message with only photos has an empty body: show how many photos it has.
            const last = c.lastBody === null ? null : c.lastIsQuote ? t('quoteCard') : c.lastBody || t('photoOnly', { count: c.lastPhotos });
            const preview = last === null ? t('noMessages') : c.lastFromMe ? t('you', { body: last }) : last;
            return (
              <li key={c.id}>
                <Link href={`${base}/messages/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-secondary/40">
                  <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-secondary text-sm font-semibold text-secondary-foreground">
                    {c.otherInitials}
                  </span>
                  <span className="grid min-w-0 flex-1 gap-0.5">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={c.unread > 0 ? 'truncate font-semibold' : 'truncate font-medium'}>{c.otherName ?? t('unnamed')}</span>
                      <time dateTime={c.lastActivityAt.toISOString()} className="shrink-0 text-xs text-muted-foreground">
                        {format.dateTime(c.lastActivityAt, { day: 'numeric', month: 'short' })}
                      </time>
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      {/* In its original language (CLAUDE.md: no translation). */}
                      <span className="truncate text-sm text-muted-foreground">{preview}</span>
                      {c.unread > 0 && (
                        <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-xs font-medium text-coral-text">
                          {t('unread', { count: c.unread })}
                        </span>
                      )}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
