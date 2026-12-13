'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { setListingPaused, submitListing } from '@/lib/server/listing-review';
import { discardRevision, submitRevision } from '@/lib/server/listing-revisions';

// Host side of the review (N3, part 4a). Errors are keys of messages → HostListings.review.errors.
export type ReviewActionResult = { ok: true } | { ok: false; error: string };

const Submit = z.object({ id: z.uuid(), ownership: z.literal('on').optional() });
const Pause = z.object({ id: z.uuid(), action: z.enum(['pause', 'resume']) });

async function refresh(id: string) {
  const locale = await getLocale();
  revalidatePath(`/${locale}/host/listings`);
  revalidatePath(`/${locale}/host/listings/${id}`);
  revalidatePath(`/${locale}/host`);
}

/** "Enviar a revisión": the server recomputes what is missing from the saved listing. */
export async function submitForReview(_prev: ReviewActionResult | null, formData: FormData): Promise<ReviewActionResult> {
  const viewer = await requireOnboardedUser();
  const parsed = Submit.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: 'generic' };
  try {
    const result = await submitListing(viewer, parsed.data.id, { ownershipDeclared: parsed.data.ownership === 'on' });
    if (!result.ok) return { ok: false, error: result.error };
  } catch {
    console.error('[listings] could not submit for review');
    return { ok: false, error: 'generic' };
  }
  await refresh(parsed.data.id);
  return { ok: true };
}

/** Pause or resume a published listing, without review (decision of 2026-12-13). */
export async function togglePause(_prev: ReviewActionResult | null, formData: FormData): Promise<ReviewActionResult> {
  const viewer = await requireOnboardedUser();
  const parsed = Pause.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: 'generic' };
  try {
    const result = await setListingPaused(viewer, parsed.data.id, parsed.data.action);
    if (!result.ok) return { ok: false, error: result.error };
  } catch {
    console.error('[listings] could not change pause');
    return { ok: false, error: 'generic' };
  }
  await refresh(parsed.data.id);
  return { ok: true };
}

const Revision = z.object({ id: z.uuid(), action: z.enum(['submit', 'discard']) });

/** Send or discard the pending changes of a published listing (N3 4b). */
export async function changeRevision(_prev: ReviewActionResult | null, formData: FormData): Promise<ReviewActionResult> {
  const viewer = await requireOnboardedUser();
  const parsed = Revision.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: 'generic' };
  try {
    const run = parsed.data.action === 'submit' ? submitRevision : discardRevision;
    const result = await run(viewer, parsed.data.id);
    if (!result.ok) return { ok: false, error: result.error };
  } catch {
    console.error('[listings] could not change the pending revision');
    return { ok: false, error: 'generic' };
  }
  await refresh(parsed.data.id);
  return { ok: true };
}
