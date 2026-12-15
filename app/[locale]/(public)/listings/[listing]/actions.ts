'use server';

import { redirect } from 'next/navigation';
import { getLocale } from 'next-intl/server';
import { z } from 'zod';
import { getViewer } from '@/lib/server/auth';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { createBookingRequest } from '@/lib/server/booking-requests';
import { MAX_PEOPLE, REQUEST_MAX_HOURS } from '@/lib/domain/booking-requests';

// "Solicitar cotización" from the listing page (N6 part 1). Errors are keys of messages →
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

  let id: string;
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
    id = result.id;
  } catch {
    console.error('[request] could not save the request');
    return { ok: false, error: 'generic' };
  }
  redirect(`/${locale}/account/requests?sent=${id}`);
}
