'use server';

import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { headers } from 'next/headers';
import { clientIp, clientUserAgent, requireOnboardedUser } from '@/lib/server/onboarding';
import { createListingDraft, saveListingDraft } from '@/lib/server/listings';
import { CATALOG_KEY, LISTING_KINDS } from '@/lib/domain/catalog';
import { ListingDraftInput } from '@/lib/domain/listings';

// Errors are keys of messages → HostListings.errors.
export type ListingFormResult =
  | { ok: true; pendingReview?: boolean }
  | { ok: false; fieldErrors?: Record<string, string>; formError?: string };

const NewListing = z.object({
  kind: z.enum(LISTING_KINDS),
  typeKey: z.string().regex(CATALOG_KEY, { error: 'typeInvalid' }).max(40),
  primaryLocale: z.enum(['es', 'en']),
  title: z.string().trim().min(1, { error: 'titleRequired' }).max(80, { error: 'textTooLong' }),
});

function firstErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? 'form');
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

/** "Nueva publicación": creates the draft and opens its edit form. */
export async function createListing(_prev: ListingFormResult | null, formData: FormData): Promise<ListingFormResult> {
  const viewer = await requireOnboardedUser(); // 1. authentication
  const locale = await getLocale();
  const parsed = NewListing.safeParse(Object.fromEntries(formData)); // 2. validation
  if (!parsed.success) return { ok: false, fieldErrors: firstErrors(parsed.error) };

  let id: string;
  try {
    const result = await createListingDraft(viewer, parsed.data); // 3. Host profile + active type
    if (!result.ok) return { ok: false, formError: result.error };
    id = result.id;
  } catch {
    console.error('[listings] could not create draft');
    return { ok: false, formError: 'generic' };
  }
  revalidatePath(`/${locale}/host/listings`);
  redirect(`/${locale}/host/listings/${id}`);
}

const Details = z.object({
  id: z.uuid(),
  zoneKey: z.union([z.literal(''), z.string().regex(CATALOG_KEY).max(40)]).optional(),
  coversAllMiami: z.literal('on').optional(),
  // Reserva Inmediata's advance signature (N8): typed name and "I accept" of the template.
  instantConsentName: z.string().max(500).optional(),
  instantConsentAgree: z.literal('on').optional(),
  address: z.string().optional(),
  lat: z.string().optional(),
  lng: z.string().optional(),
});
const Keys = z.array(z.string().regex(CATALOG_KEY).max(40)).max(100);
// Weekly hours (N4) come as JSON from the schedule editor; the rules are checked in the server.
const WeeklyHours = z
  .string()
  .max(10_000)
  .transform((v, ctx) => {
    try {
      return JSON.parse(v) as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'hoursInvalid' });
      return z.NEVER;
    }
  })
  .pipe(
    z
      .array(z.object({ weekday: z.number().int(), startMinute: z.number().int(), durationMinutes: z.number().int() }))
      .max(50),
  );

/** Saves the edit form. Ownership and status are checked on the row inside the transaction. */
export async function saveListing(_prev: ListingFormResult | null, formData: FormData): Promise<ListingFormResult> {
  const viewer = await requireOnboardedUser(); // 1. authentication
  const locale = await getLocale();
  const raw = Object.fromEntries(formData);
  const draft = ListingDraftInput.safeParse(raw); // 2. validation
  const details = Details.safeParse(raw);
  const serviceZones = Keys.safeParse(formData.getAll('serviceZones'));
  const featureKeys = Keys.safeParse(formData.getAll('features'));
  const weeklyHours = WeeklyHours.safeParse(formData.get('weeklyHours') ?? '[]');
  if (!details.success || !serviceZones.success || !featureKeys.success) return { ok: false, formError: 'generic' };
  if (!weeklyHours.success) return { ok: false, fieldErrors: { hours: 'hoursInvalid' } };

  const fieldErrors: Record<string, string> = draft.success ? {} : firstErrors(draft.error);

  // Exact location: all three together, or nothing yet (a draft can be saved without it).
  const address = (details.data.address ?? '').trim();
  const latRaw = (details.data.lat ?? '').trim();
  const lngRaw = (details.data.lng ?? '').trim();
  let location: { address: string; lat: number; lng: number } | null = null;
  if (address || latRaw || lngRaw) {
    const lat = Number(latRaw);
    const lng = Number(lngRaw);
    if (address.length < 5 || address.length > 300) fieldErrors.address = 'addressInvalid';
    if (!latRaw || !lngRaw || !Number.isFinite(lat) || !Number.isFinite(lng)) fieldErrors.pin = 'pinRequired';
    else location = { address, lat, lng };
  }
  if (!draft.success || Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };

  const h = await headers();
  const instantConsent =
    details.data.instantConsentAgree === 'on'
      ? { name: details.data.instantConsentName ?? '', ip: clientIp(h), userAgent: clientUserAgent(h) }
      : null;

  let pendingReview = false;
  try {
    // 3. authorization on this listing + 4. write, inside saveListingDraft's transaction
    const result = await saveListingDraft(viewer, details.data.id, draft.data, {
      zoneKey: details.data.zoneKey || null,
      serviceZones: serviceZones.data,
      coversAllMiami: details.data.coversAllMiami === 'on',
      featureKeys: featureKeys.data,
      location,
      weeklyHours: weeklyHours.data,
      instantConsent,
    });
    if (!result.ok) {
      if (result.error.startsWith('instantConsent')) return { ok: false, fieldErrors: { instantConsent: result.error } };
      if (result.error === 'locationInvalid') return { ok: false, fieldErrors: { pin: 'locationInvalid' } };
      if (result.error === 'zoneInvalid') return { ok: false, fieldErrors: { zone: 'zoneInvalid' } };
      if (result.error === 'hoursInvalid') return { ok: false, fieldErrors: { hours: 'hoursInvalid' } };
      return { ok: false, formError: result.error };
    }
    pendingReview = result.pendingReview ?? false;
  } catch {
    console.error('[listings] could not save draft');
    return { ok: false, formError: 'generic' };
  }
  revalidatePath(`/${locale}/host/listings`);
  revalidatePath(`/${locale}/host/listings/${details.data.id}`);
  return { ok: true, pendingReview };
}
