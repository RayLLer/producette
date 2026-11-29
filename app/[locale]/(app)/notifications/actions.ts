'use server';

import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { markAllMyNotificationsRead, markMyNotificationRead } from '@/lib/server/notifications';

const Id = z.uuid();

/** Marks one of the viewer's notifications as read and opens its link. */
export async function openNotification(formData: FormData): Promise<void> {
  const viewer = await requireOnboardedUser();
  const locale = await getLocale();
  const parsed = Id.safeParse(formData.get('id'));
  if (!parsed.success) redirect(`/${locale}/notifications`);

  // Authorization: the update is filtered by viewer.id, so another person's id does nothing.
  const { found, link } = await markMyNotificationRead(viewer, parsed.data);
  // The bell lives in the layout: refresh the whole tree, not only this page.
  revalidatePath(`/${locale}`, 'layout');
  if (found && link) redirect(`/${locale}${link === '/' ? '' : link}`);
}

export async function markAllRead(): Promise<void> {
  const viewer = await requireOnboardedUser();
  await markAllMyNotificationsRead(viewer);
  revalidatePath(`/${await getLocale()}`, 'layout'); // also the bell in the layout
}
