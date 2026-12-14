'use server';

import { z } from 'zod';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { createReport } from '@/lib/server/listing-reports';
import { REPORT_DESCRIPTION_MAX } from '@/lib/domain/listing-reports';

// "No coincide con las fotos" (N5 3c). Errors are keys of messages → ListingReport.errors.
export type ReportActionResult = { ok: true } | { ok: false; error: string };

const Report = z.object({
  id: z.uuid(),
  // Length is checked again by reportDescriptionError (trimmed); this only bounds what arrives.
  description: z.string().max(REPORT_DESCRIPTION_MAX * 2),
});

export async function sendReport(_prev: ReportActionResult | null, formData: FormData): Promise<ReportActionResult> {
  const viewer = await requireOnboardedUser(); // 1. authentication
  const parsed = Report.safeParse(Object.fromEntries(formData)); // 2. validation
  if (!parsed.success) return { ok: false, error: 'tooLong' };
  try {
    // 3. published, not the viewer's own, no open report of theirs: checked in the transaction
    const result = await createReport(viewer, parsed.data.id, parsed.data.description);
    if (!result.ok) return { ok: false, error: result.error };
  } catch {
    console.error('[report] could not save the report');
    return { ok: false, error: 'generic' };
  }
  return { ok: true };
}
