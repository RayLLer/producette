'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { toggleCalendarSlot } from '@/lib/server/host-calendar';

// Tap a half hour in the Host's calendar (N4 part 2). Errors are keys of
// messages → HostCalendar.errors.
export type ToggleResult = { ok: true; blocked: boolean } | { ok: false; error: string };

const Input = z.object({ listingId: z.uuid(), slotStart: z.iso.datetime() });

export async function toggleSlot(listingId: string, slotStart: string): Promise<ToggleResult> {
  const viewer = await requireOnboardedUser(); // 1. authentication
  const parsed = Input.safeParse({ listingId, slotStart }); // 2. validation
  if (!parsed.success) return { ok: false, error: 'generic' };
  try {
    // 3. ownership of the listing + 4. write, in toggleCalendarSlot's transaction
    const result = await toggleCalendarSlot(viewer, parsed.data.listingId, new Date(parsed.data.slotStart));
    if (!result.ok) return result;
    const locale = await getLocale();
    revalidatePath(`/${locale}/host/calendar`);
    return result;
  } catch {
    console.error('[calendar] could not toggle a slot');
    return { ok: false, error: 'generic' };
  }
}
