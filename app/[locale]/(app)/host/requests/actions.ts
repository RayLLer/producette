'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { declineRequest } from '@/lib/server/booking-requests';

/** The Host declines an open request. Returns an error key of Requests.errors, or null. */
export async function decline(id: string): Promise<string | null> {
  const viewer = await requireOnboardedUser(); // 1. authentication
  const parsed = z.uuid().safeParse(id); // 2. validation
  if (!parsed.success) return 'notFound';
  try {
    // 3. it must be an open request to one of the viewer's listings: checked with the row locked
    const result = await declineRequest(viewer, parsed.data);
    if (!result.ok) return result.error;
  } catch {
    console.error('[requests] could not decline');
    return 'generic';
  }
  revalidatePath('/[locale]/host/requests', 'layout');
  return null;
}
