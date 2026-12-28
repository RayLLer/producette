'use server';

import { z } from 'zod';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { acceptQuote, answerCounter, counterQuote, rejectQuote, setQuoteFavorite } from '@/lib/server/quotes';
import { MAX_QUOTE_CENTS, REJECT_REASONS } from '@/lib/domain/quotes';
import { generateContractPdfAfterResponse } from '@/lib/server/contracts/after-response';

// Answers to a quote (N7 part 7b): the Client accepts, rejects or counter-offers from the card in
// the chat, and the Host accepts or declines the counter-offer. Each one returns null or a key of
// Quotes.errors. lib/server/quotes.ts checks who may do it and whether the quote is still open,
// inside one transaction with the row locked. The counter-offer's price is the Client's own offer
// (like the Host's lines); the server computes the 5% and the commission at the quote's frozen
// rates. The cards of both sides update by Realtime (status trigger and the new card's message).

const Id = z.uuid();

async function run(
  action: () => Promise<{ ok: true; contractId?: string | null } | { ok: false; error: string }>,
  what: string,
): Promise<string | null> {
  try {
    const result = await action();
    if (!result.ok) return result.error;
    // An acceptance creates the contract (N8 8a); its PDF is rendered after the response.
    generateContractPdfAfterResponse(result.contractId);
    return null;
  } catch {
    console.error(`[quotes] could not ${what}`);
    return 'generic';
  }
}

export async function acceptQuoteAction(id: string): Promise<string | null> {
  const viewer = await requireOnboardedUser();
  const parsed = Id.safeParse(id);
  if (!parsed.success) return 'notFound';
  return run(() => acceptQuote(viewer, parsed.data), 'accept a quote');
}

const Reject = z.object({
  id: Id,
  reason: z.enum(REJECT_REASONS).nullable(),
  note: z.string().max(2000),
});

export async function rejectQuoteAction(input: z.input<typeof Reject>): Promise<string | null> {
  const viewer = await requireOnboardedUser();
  const parsed = Reject.safeParse(input);
  if (!parsed.success) return 'invalid';
  const { id, ...answer } = parsed.data;
  return run(() => rejectQuote(viewer, id, answer), 'reject a quote');
}

const Counter = z.object({
  id: Id,
  priceCents: z.number().int().min(0).max(MAX_QUOTE_CENTS * 10),
  note: z.string().max(2000),
  clause: z.string().max(10_000),
});

export async function counterQuoteAction(input: z.input<typeof Counter>): Promise<string | null> {
  const viewer = await requireOnboardedUser();
  const parsed = Counter.safeParse(input);
  if (!parsed.success) return 'invalid';
  const { id, ...offer } = parsed.data;
  return run(() => counterQuote(viewer, id, offer), 'send a counter-offer');
}

export async function answerCounterAction(id: string, answer: 'accept' | 'decline'): Promise<string | null> {
  const viewer = await requireOnboardedUser();
  const parsed = z.object({ id: Id, answer: z.enum(['accept', 'decline']) }).safeParse({ id, answer });
  if (!parsed.success) return 'invalid';
  return run(() => answerCounter(viewer, parsed.data.id, parsed.data.answer), 'answer a counter-offer');
}

/** The Client's star on a quote (7c): from the card in the chat and from "Mis cotizaciones". */
export async function setQuoteFavoriteAction(id: string, favorite: boolean): Promise<string | null> {
  const viewer = await requireOnboardedUser();
  const parsed = z.object({ id: Id, favorite: z.boolean() }).safeParse({ id, favorite });
  if (!parsed.success) return 'invalid';
  return run(() => setQuoteFavorite(viewer, parsed.data.id, parsed.data.favorite), 'change a favorite');
}
