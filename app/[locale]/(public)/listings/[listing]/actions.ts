'use server';

import { redirect } from 'next/navigation';
import { getLocale } from 'next-intl/server';
import { z } from 'zod';
import { getViewer } from '@/lib/server/auth';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { createBookingRequest } from '@/lib/server/booking-requests';
import { openConversationFromListing } from '@/lib/server/chat';
import { MAX_PEOPLE, REQUEST_MAX_HOURS } from '@/lib/domain/booking-requests';
import { generateContractPdfAfterResponse } from '@/lib/server/contracts/after-response';

// "Solicitar cotización" from the listing page (N6 part 1), or "Reservar ahora" with Reserva
// Inmediata (N7 7c: the server decides; the button only previews it). Errors are keys of messages →
// PublicListing.request.errors. Without a session it returns where to log in: the login brings
// the person back to this listing with the same choices.
export type RequestActionResult = { ok: false; error: string } | { ok: false; login: string };

const Request = z.object({
  id: z.uuid(),
  segment: z.string().min(1).max(200),
  date: z.iso.date(),
  start: z.iso.datetime(),
  hours: z.coerce.number().int().min(1).max(REQUEST_MAX_HOURS),
  people: z.coerce.number().int().min(1).max(MAX_PEOPLE),
  type: z.string().min(1).max(40),
});

export async function sendRequest(_prev: RequestActionResult | null, formData: FormData): Promise<RequestActionResult> {
  const parsed = Request.safeParse(Object.fromEntries(formData)); // 2. validation (shape)
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const input = parsed.data;
  const locale = await getLocale();

  if (!(await getViewer())) {
    const back = new URLSearchParams({ date: input.date, start: input.start, hours: String(input.hours), people: String(input.people), type: input.type });
    const next = `/${locale}/listings/${encodeURIComponent(input.segment)}?${back.toString()}`;
    return { ok: false, login: `/${locale}/login?next=${encodeURIComponent(next)}` };
  }
  const viewer = await requireOnboardedUser(); // 1. authentication (and onboarding done)

  let destination: string;
  try {
    // 3. authorization and the rules (public listing, not the viewer's own, free hours, one open
    // request per listing) are checked inside the transaction.
    const result = await createBookingRequest(viewer, {
      listingId: input.id,
      start: new Date(input.start),
      hours: input.hours,
      people: input.people,
      productionTypeKey: input.type,
    });
    if (!result.ok) return { ok: false, error: result.error };
    // Reserva Inmediata (N7 7c, N8): booked at once; the accepted quote is a card in the chat and
    // its contract waits for the Client (the Host signed in advance).
    generateContractPdfAfterResponse(result.contractId);
    destination = result.instantQuoteId
      ? `/${locale}/account/messages/${result.conversationId}`
      : `/${locale}/account/requests?sent=${result.id}`;
  } catch {
    console.error('[request] could not save the request');
    return { ok: false, error: 'generic' };
  }
  redirect(destination);
}

// "Contactar al Host" (N6 2a; decision of 2026-12-15): opens the pair's conversation, the same one
// requests use. Without a session it returns where to log in (back to this listing).
export type ContactActionResult = { ok: false; error: string } | { ok: false; login: string };

const Contact = z.object({ id: z.uuid(), segment: z.string().min(1).max(200) });

export async function contactHost(_prev: ContactActionResult | null, formData: FormData): Promise<ContactActionResult> {
  const parsed = Contact.safeParse(Object.fromEntries(formData)); // 2. validation (shape)
  if (!parsed.success) return { ok: false, error: 'invalid' };
  const locale = await getLocale();
  if (!(await getViewer())) {
    const next = `/${locale}/listings/${encodeURIComponent(parsed.data.segment)}`;
    return { ok: false, login: `/${locale}/login?next=${encodeURIComponent(next)}` };
  }
  const viewer = await requireOnboardedUser(); // 1. authentication (and onboarding done)

  let id: string;
  try {
    // 3. a public listing that isn't the viewer's own, checked in the transaction
    const result = await openConversationFromListing(viewer, parsed.data.id);
    if (!result.ok) return { ok: false, error: result.error };
    id = result.id;
  } catch {
    console.error('[chat] could not open a conversation');
    return { ok: false, error: 'generic' };
  }
  redirect(`/${locale}/account/messages/${id}`);
}
