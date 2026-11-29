'use server';

import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { requireUser } from '@/lib/server/auth';
import { setActiveMode } from '@/lib/server/site';

const Mode = z.enum(['client', 'host']);

/**
 * Top-bar switch between Modo Cliente and Modo Host. Without a Host profile (N2 creates it),
 * "Host" leads to the page that explains how to become a Host instead of changing the mode.
 */
export async function switchMode(formData: FormData): Promise<void> {
  const viewer = await requireUser();
  const locale = await getLocale();
  const parsed = Mode.safeParse(formData.get('mode'));
  if (!parsed.success) redirect(`/${locale}`);

  const changed = await setActiveMode(viewer, parsed.data);
  if (!changed) redirect(`/${locale}/become-a-host`);
  // The bar (layout) shows the mode: refresh the whole tree, not only the target page.
  revalidatePath(`/${locale}`, 'layout');
  // N2 adds the Host panel; until then both modes land on the home page.
  redirect(`/${locale}`);
}
