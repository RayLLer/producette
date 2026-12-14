'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { updateMyHostBio } from '@/lib/server/host-profile';
import { normalizeBio } from '@/lib/domain/profile';

export type HostProfileResult = { ok: true } | { ok: false; bioError?: string; formError?: 'generic' | 'notHost' };

// Error values are keys of messages/*.json → HostMyProfile.errors.
const Input = z.object({ bio: z.string().max(5000) });

/** "Sobre ti como Host". The name is the account's and is edited in the Client "Mi perfil". */
export async function saveHostBio(_prev: HostProfileResult | null, formData: FormData): Promise<HostProfileResult> {
  const viewer = await requireOnboardedUser(); // 1. authentication
  const parsed = Input.safeParse(Object.fromEntries(formData)); // 2. validation
  if (!parsed.success) return { ok: false, formError: 'generic' };
  const bio = normalizeBio(parsed.data.bio);
  if (!bio.ok) return { ok: false, bioError: bio.error };

  // 3. authorization: only the viewer's own Host profile (filtered by viewer.id).
  try {
    if (!(await updateMyHostBio(viewer, bio.value))) return { ok: false, formError: 'notHost' };
  } catch (err) {
    console.error(`[host-profile] could not save (${err instanceof Error ? err.name : 'unknown'})`);
    return { ok: false, formError: 'generic' };
  }
  revalidatePath('/[locale]/host/profile', 'page');
  revalidatePath('/[locale]/hosts/[profile]', 'page');
  return { ok: true };
}
