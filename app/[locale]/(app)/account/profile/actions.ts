'use server';

import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { createClient } from '@/lib/supabase/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { updateMyClientProfile } from '@/lib/server/profile';
import { normalizeDisplayName } from '@/lib/domain/onboarding';
import { normalizeBio } from '@/lib/domain/profile';

export type ProfileResult =
  | { ok: true }
  | { ok: false; fieldErrors?: Partial<Record<'displayName' | 'bio', string>>; formError?: string };

// Error values are keys of messages/*.json → Account.profile.errors.
const Input = z.object({
  displayName: z.string().max(200),
  bio: z.string().max(5000),
  locale: z.enum(['es', 'en']),
});

export async function saveProfile(_prev: ProfileResult | null, formData: FormData): Promise<ProfileResult> {
  const viewer = await requireOnboardedUser(); // 1. authentication
  const parsed = Input.safeParse(Object.fromEntries(formData)); // 2. validation
  if (!parsed.success) return { ok: false, formError: 'generic' };

  const displayName = normalizeDisplayName(parsed.data.displayName);
  const bio = normalizeBio(parsed.data.bio);
  const fieldErrors: Partial<Record<'displayName' | 'bio', string>> = {};
  if (!displayName) fieldErrors.displayName = 'nameInvalid';
  if (!bio.ok) fieldErrors.bio = bio.error;
  if (!displayName || !bio.ok) return { ok: false, fieldErrors };

  // 3. authorization: the viewer only edits their own profile (filtered by viewer.id).
  try {
    await updateMyClientProfile(viewer, { displayName, bio: bio.value, locale: parsed.data.locale });
  } catch (err) {
    console.error(`[profile] could not save (${err instanceof Error ? err.name : 'unknown'})`);
    return { ok: false, formError: 'generic' };
  }

  // The Auth emails read the language from the user metadata: keep it in sync on every save.
  await (await createClient()).auth.updateUser({ data: { locale: parsed.data.locale } });

  // The bar (layout) shows the name and initials: refresh it too.
  revalidatePath(`/${parsed.data.locale}`, 'layout');

  // Choosing another language also switches the interface.
  if (parsed.data.locale !== (await getLocale())) {
    redirect(`/${parsed.data.locale}/account/profile?saved=1`);
  }
  return { ok: true };
}
