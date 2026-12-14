'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/server/auth';
import { dismissReports, pauseReportedListing } from '@/lib/server/listing-reports';

// "No coincide con las fotos" (N5 3c; decisions of 2026-12-14): admin and soporte dismiss the
// open reports of a listing or pause it, always with a reason that goes to audit_log (and, when
// pausing, to the Host). Errors are keys of messages → Admin.reports.errors.
export type ResolveResult = { ok: true; outcome: 'dismiss' | 'pause' } | { ok: false; error: string };

const Resolve = z.object({
  listingId: z.uuid(),
  outcome: z.enum(['dismiss', 'pause']),
  reason: z.string().trim().min(1, { error: 'reasonRequired' }).max(1000, { error: 'reasonTooLong' }),
});

export async function resolveReports(_prev: ResolveResult | null, formData: FormData): Promise<ResolveResult> {
  const actor = await requireRole(['admin', 'soporte']); // 1. authentication + role
  const parsed = Resolve.safeParse(Object.fromEntries(formData)); // 2. validation
  if (!parsed.success) {
    const reasonIssue = parsed.error.issues.find((i) => i.path[0] === 'reason');
    return { ok: false, error: reasonIssue?.message ?? 'generic' };
  }
  const { listingId, outcome, reason } = parsed.data;
  try {
    // 3. open reports / a listing that can be paused: checked with the row locked, in the transaction
    const result = outcome === 'pause' ? await pauseReportedListing(actor, listingId, reason) : await dismissReports(actor, listingId, reason);
    if (!result.ok) return { ok: false, error: result.error };
  } catch {
    console.error('[admin] could not resolve reports');
    return { ok: false, error: 'generic' };
  }
  revalidatePath('/admin/reports');
  revalidatePath(`/admin/reports/${listingId}`);
  return { ok: true, outcome };
}
