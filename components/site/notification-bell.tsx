import { Bell } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { unreadBadge } from '@/lib/domain/notifications';
import { countMyUnread } from '@/lib/server/notifications';
import type { Viewer } from '@/lib/server/auth';

// Bell with the unread count. It refreshes on every navigation (server render); live updates
// would use broadcast on a private channel (CLAUDE.md) when a stage needs them.
export async function NotificationBell({ viewer }: { viewer: Viewer }) {
  const t = await getTranslations('Notifications');
  const unread = await countMyUnread(viewer);
  const badge = unreadBadge(unread);

  return (
    <Link
      href="/notifications"
      aria-label={unread > 0 ? t('bellUnread', { count: unread }) : t('bell')}
      className="relative grid size-11 place-items-center rounded-full text-muted-foreground hover:text-foreground"
    >
      <Bell className="size-5" aria-hidden="true" />
      {badge && (
        <span
          aria-hidden="true"
          className="absolute right-1.5 top-1.5 grid min-w-5 place-items-center rounded-full bg-secondary px-1 text-[11px] font-bold leading-5 text-secondary-foreground"
        >
          {badge}
        </span>
      )}
    </Link>
  );
}
