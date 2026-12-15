'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { requireRole } from '@/lib/server/auth';
import { markBlocksReviewed } from '@/lib/server/chat';

// "Mensajes bloqueados" (N6 2a; decision of 2026-12-15): admin and soporte mark the blocks of a
// conversation reviewed, with a note that goes to audit_log. Errors are keys of messages →
// Admin.blocked.errors.
export type ReviewResult = { ok: true } | { ok: false; error: string };

const Review = z.object({
  conversationId: z.uuid(),
  note: z.string().trim().min(1, { error: 'noteRequired' }).max(1000, { error: 'noteTooLong' }),
});

export async function reviewBlocks(_prev: ReviewResult | null, formData: FormData): Promise<ReviewResult> {
  const actor = await requireRole(['admin', 'soporte']); // 1. authentication + role
  const parsed = Review.safeParse(Object.fromEntries(formData)); // 2. validation
  if (!parsed.success) {
    const noteIssue = parsed.error.issues.find((i) => i.path[0] === 'note');
    return { ok: false, error: noteIssue?.message ?? 'generic' };
  }
  const { conversationId, note } = parsed.data;
  try {
    // 3. unreviewed blocks: checked with the conversation locked, in the transaction
    const result = await markBlocksReviewed(actor, conversationId, note);
    if (!result.ok) return { ok: false, error: result.error };
  } catch {
    console.error('[admin] could not mark blocks reviewed');
    return { ok: false, error: 'generic' };
  }
  revalidatePath('/admin/messages');
  revalidatePath(`/admin/messages/${conversationId}`);
  return { ok: true };
}
