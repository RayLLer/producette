import 'server-only';
import { and, count, desc, eq, isNull, sql } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import { notifications } from '@/lib/server/db/generated/schema';
import { enqueueEmail } from '@/lib/server/emails/outbox';
import { notificationLink, type NotificationKind } from '@/lib/domain/notifications';
import type { Viewer } from '@/lib/server/auth';

export type NotificationParams = Record<string, string | number>;

/**
 * Creates a notification INSIDE the caller's transaction (the state change that causes it).
 * With `email: true` the same transaction queues an email in email_outbox (sent by sweep in
 * the recipient's language), so the email goes out if and only if the change commits.
 */
export async function notify(
  tx: Tx,
  input: {
    userId: string;
    kind: NotificationKind;
    params?: NotificationParams;
    link?: string;
    email?: boolean;
    /** The email waits this long before going out (the bell doesn't). */
    emailDelaySeconds?: number;
  },
): Promise<string> {
  const link = notificationLink(input.link);
  const [row] = await tx
    .insert(notifications)
    .values({ userId: input.userId, kind: input.kind, params: input.params ?? {}, link })
    .returning({ id: notifications.id });
  if (!row) throw new Error('notification_not_created');

  if (input.email) {
    await enqueueEmail(tx, {
      template: 'notification',
      toUserId: input.userId,
      dedupeKey: `notification/${row.id}`,
      props: { kind: input.kind, params: input.params ?? {}, link },
      delaySeconds: input.emailDelaySeconds,
    });
  }
  return row.id;
}

export interface MyNotification {
  id: string;
  kind: string;
  params: NotificationParams;
  link: string | null;
  read: boolean;
  createdAt: string;
}

export async function listMyNotifications(viewer: Viewer, limit = 50): Promise<MyNotification[]> {
  const rows = await db
    .select({
      id: notifications.id,
      kind: notifications.kind,
      params: notifications.params,
      link: notifications.link,
      readAt: notifications.readAt,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .where(eq(notifications.userId, viewer.id))
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    params: (r.params ?? {}) as NotificationParams,
    link: r.link,
    read: r.readAt !== null,
    createdAt: r.createdAt,
  }));
}

export async function countMyUnread(viewer: Viewer): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, viewer.id), isNull(notifications.readAt)));
  return row?.n ?? 0;
}

/** Marks one of the viewer's notifications as read; returns its link (or null). */
export async function markMyNotificationRead(viewer: Viewer, id: string): Promise<{ found: boolean; link: string | null }> {
  const [row] = await db
    .update(notifications)
    .set({ readAt: sql`coalesce(${notifications.readAt}, now())` })
    .where(and(eq(notifications.id, id), eq(notifications.userId, viewer.id)))
    .returning({ link: notifications.link });
  return { found: Boolean(row), link: row?.link ?? null };
}

export async function markAllMyNotificationsRead(viewer: Viewer): Promise<void> {
  await db
    .update(notifications)
    .set({ readAt: sql`now()` })
    .where(and(eq(notifications.userId, viewer.id), isNull(notifications.readAt)));
}
