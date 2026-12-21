'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { sendQuote, withdrawQuote } from '@/lib/server/quotes';
import { LINE_KINDS, MAX_QUOTE_LINES } from '@/lib/domain/quotes';
import { QUOTE_VALIDITY_DAYS } from '@/lib/domain/deadlines';
import { SLOT_MINUTES } from '@/lib/domain/availability';
import { wallClockToInstant } from '@/lib/domain/time-zone';

// Quotes (N7 part 7a): the Host sends and withdraws. Errors are keys of Quotes.errors. The rules,
// the fees and the checks on the conversation, the request and the listing run in
// lib/server/quotes.ts inside one transaction; the lines' prices are the Host's offer, and the
// server adds them and computes the 5% and the commission itself.

const Line = z.object({
  kind: z.enum(LINE_KINDS),
  description: z.string().max(500),
  quantity: z.number().int(),
  unitCents: z.number().int(),
});

const Send = z.object({
  conversationId: z.uuid(),
  requestId: z.uuid().nullable(),
  listingId: z.uuid(),
  /** Day and start in Miami (America/New_York); with a request they come from it. */
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startMinute: z.number().int().min(0).max(24 * 60 - SLOT_MINUTES),
  hours: z.number().int(),
  title: z.string().max(500),
  lines: z.array(Line).max(MAX_QUOTE_LINES + 1),
  clause: z.string().max(5000),
  validityDays: z.number().int().min(QUOTE_VALIDITY_DAYS.min).max(QUOTE_VALIDITY_DAYS.max),
});

export type SendQuoteResult = { ok: true; conversationId: string } | { ok: false; error: string };

export async function sendQuoteAction(input: z.input<typeof Send>): Promise<SendQuoteResult> {
  const viewer = await requireOnboardedUser(); // 1. authentication
  const parsed = Send.safeParse(input); // 2. validation
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const { date, startMinute, ...rest } = parsed.data;
  try {
    // 3. authorization (the Host of that conversation, listing and request) and the rules
    const result = await sendQuote(viewer, { ...rest, start: wallClockToInstant(date, startMinute) });
    if (!result.ok) return result;
  } catch {
    console.error('[quotes] could not send a quote');
    return { ok: false, error: 'generic' };
  }
  revalidatePath('/[locale]/host', 'layout');
  return { ok: true, conversationId: parsed.data.conversationId };
}

/** The Host withdraws a quote the Client hasn't answered. Returns an error key, or null. */
export async function withdrawQuoteAction(id: string): Promise<string | null> {
  const viewer = await requireOnboardedUser();
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success) return 'notFound';
  try {
    const result = await withdrawQuote(viewer, parsed.data);
    if (!result.ok) return result.error;
  } catch {
    console.error('[quotes] could not withdraw a quote');
    return 'generic';
  }
  return null;
}
