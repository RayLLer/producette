'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/server/auth';
import { approveListing, rejectListing } from '@/lib/server/listing-review';
import { approveRevision, rejectRevision } from '@/lib/server/listing-revisions';

// Approve or reject, in the review queue: a new listing, or the changes of a published one
// (N3 4b). Admin and soporte (decision of 2026-12-13), always with a reason that goes to
// audit_log (and, when rejecting, to the Host). Errors are keys of messages → Admin.review.errors.
export type DecisionResult = { ok: true; decision: 'approve' | 'reject'; founderNumber: number | null } | { ok: false; error: string };

const Decision = z.object({
  id: z.uuid(),
  // listing = a new listing in review (id of the listing); revision = changes (id of the revision)
  target: z.enum(['listing', 'revision']).default('listing'),
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().min(1, { error: 'reasonRequired' }).max(1000, { error: 'reasonTooLong' }),
});

export async function decideListing(_prev: DecisionResult | null, formData: FormData): Promise<DecisionResult> {
  const actor = await requireRole(['admin', 'soporte']); // 1. authentication + role
  const parsed = Decision.safeParse(Object.fromEntries(formData)); // 2. validation
  if (!parsed.success) {
    const reasonIssue = parsed.error.issues.find((i) => i.path[0] === 'reason');
    return { ok: false, error: reasonIssue?.message ?? 'generic' };
  }
  const { id, target, decision, reason } = parsed.data;
  let founderNumber: number | null = null;
  try {
    // 3. the listing or revision must be in review: checked with the row locked, in the transaction
    if (target === 'revision') {
      const result = decision === 'approve' ? await approveRevision(actor, id, reason) : await rejectRevision(actor, id, reason);
      if (!result.ok) return { ok: false, error: result.error };
    } else if (decision === 'approve') {
      const result = await approveListing(actor, id, reason);
      if (!result.ok) return { ok: false, error: result.error };
      founderNumber = result.founderNumber;
    } else {
      const result = await rejectListing(actor, id, reason);
      if (!result.ok) return { ok: false, error: result.error };
    }
  } catch {
    console.error('[admin] could not decide on listing');
    return { ok: false, error: 'generic' };
  }
  revalidatePath('/admin/review');
  return { ok: true, decision, founderNumber };
}
