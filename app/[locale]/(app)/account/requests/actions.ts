'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { withdrawRequest } from '@/lib/server/booking-requests';

/** The Client withdraws an open request. Returns an error key of Requests.errors, or null. */
export async function withdraw(id: string): Promise<string | null> {
  const viewer = await requireOnboardedUser(); // 1. authentication
  const parsed = z.uuid().safeParse(id); // 2. validation
  if (!parsed.success) return 'notFound';
  try {
    // 3. it must be the viewer's own open request: checked with the row locked
    const result = await withdrawRequest(viewer, parsed.data);
    if (!result.ok) return result.error;
  } catch {
    console.error('[requests] could not withdraw');
    return 'generic';
  }
  revalidatePath('/[locale]/account/requests', 'page');
  return null;
}
