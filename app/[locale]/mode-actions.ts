'use server';

import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { requireUser } from '@/lib/server/auth';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { setActiveMode } from '@/lib/server/site';
import { activateHostMode } from '@/lib/server/host';

const Mode = z.enum(['client', 'host']);

/**
 * Top-bar switch between Modo Cliente and Modo Host. Without a Host profile, "Host" leads to
 * the page that explains how to become a Host instead of changing the mode.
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
  redirect(parsed.data === 'host' ? `/${locale}/host` : `/${locale}/account`);
}

export type ActivateHostResult = { ok: false; error: 'activateError' } | null;

/** "Activar Modo Host" on Publica tu espacio: creates the Host profile and opens the Host panel. */
export async function activateHost(): Promise<ActivateHostResult> {
  const viewer = await requireOnboardedUser();
  const locale = await getLocale();
  try {
    await activateHostMode(viewer);
  } catch {
    console.error('[host] could not activate Host mode');
    return { ok: false, error: 'activateError' };
  }
  revalidatePath(`/${locale}`, 'layout');
  redirect(`/${locale}/host`);
}
