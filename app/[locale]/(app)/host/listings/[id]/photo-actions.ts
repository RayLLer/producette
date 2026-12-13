'use server';

import { z } from 'zod';
import { revalidatePath } from 'next/cache';
import { getLocale } from 'next-intl/server';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import {
  createPhotoUpload,
  deleteListingPhoto,
  moveListingPhoto,
  processUploadedPhoto,
  type ListingPhoto,
  type PhotoError,
} from '@/lib/server/photos';

// Photos of a listing (N3, part 3). The file itself never goes through a Server Action (body
// limit): the browser uploads it to Storage with the signed URL these actions issue. Errors
// are keys of messages → HostListings.photos.errors. Ownership and status are checked in
// lib/server/photos.ts on every call.
type Fail = { ok: false; error: PhotoError | 'generic' };

const Id = z.uuid();
const NewUpload = z.object({ contentType: z.string().max(100), size: z.number().int().nonnegative() });

async function refresh(listingId: string) {
  const locale = await getLocale();
  revalidatePath(`/${locale}/host/listings/${listingId}`);
}

export async function requestPhotoUpload(listingId: string, file: unknown): Promise<{ ok: true; path: string; token: string } | Fail> {
  const viewer = await requireOnboardedUser();
  const id = Id.safeParse(listingId);
  const input = NewUpload.safeParse(file);
  if (!id.success || !input.success) return { ok: false, error: 'generic' };
  try {
    return await createPhotoUpload(viewer, id.data, input.data);
  } catch {
    console.error('[photos] could not create upload URL');
    return { ok: false, error: 'uploadFailed' };
  }
}

export async function finishPhotoUpload(listingId: string, path: string): Promise<{ ok: true; photo: ListingPhoto } | Fail> {
  const viewer = await requireOnboardedUser();
  const id = Id.safeParse(listingId);
  const p = z.string().max(200).safeParse(path);
  if (!id.success || !p.success) return { ok: false, error: 'generic' };
  try {
    const result = await processUploadedPhoto(viewer, id.data, p.data);
    if (result.ok) await refresh(id.data);
    return result;
  } catch {
    console.error('[photos] could not process photo');
    return { ok: false, error: 'uploadFailed' };
  }
}

export async function removePhoto(listingId: string, photoId: string): Promise<{ ok: true } | Fail> {
  const viewer = await requireOnboardedUser();
  const ids = z.tuple([Id, Id]).safeParse([listingId, photoId]);
  if (!ids.success) return { ok: false, error: 'generic' };
  try {
    const result = await deleteListingPhoto(viewer, ids.data[0], ids.data[1]);
    if (result.ok) await refresh(ids.data[0]);
    return result;
  } catch {
    console.error('[photos] could not delete photo');
    return { ok: false, error: 'generic' };
  }
}

export async function shiftPhoto(listingId: string, photoId: string, direction: unknown): Promise<{ ok: true } | Fail> {
  const viewer = await requireOnboardedUser();
  const parsed = z.tuple([Id, Id, z.union([z.literal(-1), z.literal(1)])]).safeParse([listingId, photoId, direction]);
  if (!parsed.success) return { ok: false, error: 'generic' };
  try {
    const result = await moveListingPhoto(viewer, ...parsed.data);
    if (result.ok) await refresh(parsed.data[0]);
    return result;
  } catch {
    console.error('[photos] could not reorder photos');
    return { ok: false, error: 'generic' };
  }
}
