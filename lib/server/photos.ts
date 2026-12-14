import 'server-only';
import { randomUUID } from 'node:crypto';
import { asc, count, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/server/db';
import { listingPhotos, listings } from '@/lib/server/db/generated/schema';
import type { Viewer } from '@/lib/server/auth';
import { publicStorageUrl, supabaseAdmin } from '@/lib/server/supabase-admin';
import { ImageRejected, processListingPhoto, type ImageRejectReason } from '@/lib/server/image-processing';
import {
  MAX_PHOTOS,
  PHOTO_WIDTHS,
  isAcceptedUpload,
  isUploadPathFor,
  movePhoto,
  photoVariantPath,
  uploadPath,
} from '@/lib/domain/photos';
import type { ListingStatus } from '@/lib/domain/listings';
import { canRemovePhoto, editsLive } from '@/lib/domain/listing-revisions';
import { photoMinimumApplies } from '@/lib/domain/listing-reports';
import { ensureRevisionForPhotos } from '@/lib/server/listing-revisions';

// Listing photos (N3, part 3; docs/publicaciones.md → Fotos). Flow:
// 1. createPhotoUpload: the server checks the listing and issues a signed upload URL to the
//    private bucket photo-uploads at <listingId>/<uuid>. The browser never chooses the path.
// 2. The browser uploads the original with uploadToSignedUrl.
// 3. processUploadedPhoto: the server downloads it, processes it with sharp (no EXIF/GPS, three
//    WebP widths), publishes the variants in listing-photos, saves the row and deletes the
//    original. One photo per call (function time limit).

const UPLOADS = 'photo-uploads';
const PUBLIC = 'listing-photos';
const EDITABLE: readonly ListingStatus[] = ['draft', 'rejected'];
const YEAR_SECONDS = String(60 * 60 * 24 * 365);

export type PhotoError =
  | 'notFound'
  | 'notEditable'
  | 'tooMany'
  | 'typeInvalid'
  | 'uploadFailed'
  | 'tooFewPhotos'
  | 'revisionInReview'
  | ImageRejectReason;

export interface ListingPhoto {
  id: string;
  position: number;
  width: number;
  height: number;
  /** False: a new photo of a published listing, waiting for review (not shown to the public). */
  approved: boolean;
  /** Public URLs by width (400, 800, 1600). */
  src: Record<(typeof PHOTO_WIDTHS)[number], string>;
}

function urlsFor(listingId: string, photoId: string): ListingPhoto['src'] {
  return Object.fromEntries(
    PHOTO_WIDTHS.map((w) => [w, publicStorageUrl(PUBLIC, photoVariantPath(listingId, photoId, w))]),
  ) as ListingPhoto['src'];
}

/** Photos of a listing in order (the first one is the cover). The caller authorizes. */
export async function listListingPhotos(listingId: string): Promise<ListingPhoto[]> {
  const rows = await db
    .select({
      id: listingPhotos.id,
      position: listingPhotos.position,
      width: listingPhotos.width,
      height: listingPhotos.height,
      approved: listingPhotos.approved,
    })
    .from(listingPhotos)
    .where(eq(listingPhotos.listingId, listingId))
    .orderBy(asc(listingPhotos.position));
  return rows.map((r) => ({ ...r, src: urlsFor(listingId, r.id) }));
}

/** The listing exists, is the viewer's and can be edited. */
async function ownEditableListing(viewer: Viewer, listingId: string): Promise<PhotoError | null> {
  const [row] = await db
    .select({ host: listings.hostUserId, status: listings.status })
    .from(listings)
    .where(eq(listings.id, listingId));
  if (!row || row.host !== viewer.id) return 'notFound';
  if (!EDITABLE.includes(row.status as ListingStatus) && !editsLive(row.status as ListingStatus)) return 'notEditable';
  return null;
}

async function isLive(listingId: string): Promise<boolean> {
  const [row] = await db.select({ status: listings.status }).from(listings).where(eq(listings.id, listingId));
  return Boolean(row && editsLive(row.status as ListingStatus));
}

async function minimumApplies(listingId: string): Promise<boolean> {
  const [row] = await db.select({ status: listings.status, panelPausedAt: listings.panelPausedAt }).from(listings).where(eq(listings.id, listingId));
  return Boolean(row && photoMinimumApplies({ status: row.status as ListingStatus, panelPaused: row.panelPausedAt !== null }));
}

async function photoCount(listingId: string): Promise<number> {
  const [row] = await db.select({ n: count() }).from(listingPhotos).where(eq(listingPhotos.listingId, listingId));
  return row?.n ?? 0;
}

/** Step 1: a signed URL to upload one original. */
export async function createPhotoUpload(
  viewer: Viewer,
  listingId: string,
  file: { contentType: string; size: number },
): Promise<{ ok: true; path: string; token: string } | { ok: false; error: PhotoError }> {
  const denied = await ownEditableListing(viewer, listingId);
  if (denied) return { ok: false, error: denied };
  if (!isAcceptedUpload(file.contentType, file.size)) return { ok: false, error: 'typeInvalid' };
  if ((await photoCount(listingId)) >= MAX_PHOTOS) return { ok: false, error: 'tooMany' };

  const path = uploadPath(listingId, randomUUID());
  const { data, error } = await supabaseAdmin().storage.from(UPLOADS).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: 'uploadFailed' };
  return { ok: true, path: data.path, token: data.token };
}

/** Step 3: process the uploaded original. The original is deleted whatever happens. */
export async function processUploadedPhoto(
  viewer: Viewer,
  listingId: string,
  path: string,
): Promise<{ ok: true; photo: ListingPhoto } | { ok: false; error: PhotoError }> {
  if (!isUploadPathFor(listingId, path)) return { ok: false, error: 'notFound' };
  const storage = supabaseAdmin().storage;
  try {
    const denied = await ownEditableListing(viewer, listingId);
    if (denied) return { ok: false, error: denied };

    const { data: original, error: downloadError } = await storage.from(UPLOADS).download(path);
    if (downloadError || !original) return { ok: false, error: 'uploadFailed' };

    let processed;
    try {
      processed = await processListingPhoto(Buffer.from(await original.arrayBuffer()));
    } catch (err) {
      if (err instanceof ImageRejected) return { ok: false, error: err.code };
      throw err;
    }

    const photoId = path.split('/')[1]!;
    const published: string[] = [];
    for (const v of processed.variants) {
      const target = photoVariantPath(listingId, photoId, v.width);
      const { error } = await storage
        .from(PUBLIC)
        .upload(target, v.buffer, { contentType: 'image/webp', upsert: false, cacheControl: YEAR_SECONDS });
      if (error) {
        if (published.length) await storage.from(PUBLIC).remove(published);
        return { ok: false, error: 'uploadFailed' };
      }
      published.push(target);
    }

    // Position and the limit are decided with the listing row locked (concurrent uploads).
    // A new photo of a published listing waits for review in its open revision (N3 4b).
    const live = await isLive(listingId);
    const saved = await db.transaction(async (tx) => {
      await tx.select({ id: listings.id }).from(listings).where(eq(listings.id, listingId)).for('update');
      const [{ n } = { n: 0 }] = await tx.select({ n: count() }).from(listingPhotos).where(eq(listingPhotos.listingId, listingId));
      if (n >= MAX_PHOTOS) return 'tooMany' as const;
      if (live) {
        const revision = await ensureRevisionForPhotos(tx, listingId);
        if (!revision.ok) return 'revisionInReview' as const;
      }
      await tx.insert(listingPhotos).values({
        id: photoId,
        listingId,
        position: n,
        width: processed.width,
        height: processed.height,
        approved: !live,
      });
      return n;
    });
    if (typeof saved === 'string') {
      await storage.from(PUBLIC).remove(published);
      return { ok: false, error: saved };
    }
    return {
      ok: true,
      photo: {
        id: photoId,
        position: saved,
        width: processed.width,
        height: processed.height,
        approved: !live,
        src: urlsFor(listingId, photoId),
      },
    };
  } finally {
    await storage.from(UPLOADS).remove([path]);
  }
}

/** Deletes a photo (row and public variants) and closes the gap in the order. */
export async function deleteListingPhoto(
  viewer: Viewer,
  listingId: string,
  photoId: string,
): Promise<{ ok: true } | { ok: false; error: PhotoError }> {
  const denied = await ownEditableListing(viewer, listingId);
  if (denied) return { ok: false, error: denied };
  const live = await minimumApplies(listingId);
  const removed = await db.transaction(async (tx) => {
    // A live listing never drops below MIN_PHOTOS visible photos (decision of 2026-12-13), except
    // while the panel has it paused (N5 3c): checked again when it is sent to review.
    const [target] = await tx
      .select({ approved: listingPhotos.approved })
      .from(listingPhotos)
      .where(sql`${listingPhotos.id} = ${photoId} and ${listingPhotos.listingId} = ${listingId}`)
      .for('update');
    if (!target) return 'notFound' as const;
    const [{ n: approvedCount } = { n: 0 }] = await tx
      .select({ n: count() })
      .from(listingPhotos)
      .where(sql`${listingPhotos.listingId} = ${listingId} and ${listingPhotos.approved}`);
    if (!canRemovePhoto({ live, approvedPhotos: approvedCount, removingApproved: target.approved })) return 'tooFewPhotos' as const;
    const [row] = await tx
      .delete(listingPhotos)
      .where(sql`${listingPhotos.id} = ${photoId} and ${listingPhotos.listingId} = ${listingId}`)
      .returning({ position: listingPhotos.position });
    if (!row) return 'notFound' as const;
    await tx
      .update(listingPhotos)
      .set({ position: sql`${listingPhotos.position} - 1` })
      .where(sql`${listingPhotos.listingId} = ${listingId} and ${listingPhotos.position} > ${row.position}`);
    return 'ok' as const;
  });
  if (removed !== 'ok') return { ok: false, error: removed };
  await supabaseAdmin()
    .storage.from(PUBLIC)
    .remove(PHOTO_WIDTHS.map((w) => photoVariantPath(listingId, photoId, w)));
  return { ok: true };
}

/** Moves a photo one place up or down; the first one is the cover. */
export async function moveListingPhoto(
  viewer: Viewer,
  listingId: string,
  photoId: string,
  direction: -1 | 1,
): Promise<{ ok: true } | { ok: false; error: PhotoError }> {
  const denied = await ownEditableListing(viewer, listingId);
  if (denied) return { ok: false, error: denied };
  await db.transaction(async (tx) => {
    const rows = await tx
      .select({ id: listingPhotos.id })
      .from(listingPhotos)
      .where(eq(listingPhotos.listingId, listingId))
      .orderBy(asc(listingPhotos.position))
      .for('update');
    const order = movePhoto(
      rows.map((r) => r.id),
      photoId,
      direction,
    );
    // The unique (listing_id, position) is deferred: swapping is checked at commit.
    for (const [position, id] of order.entries()) {
      await tx.update(listingPhotos).set({ position }).where(eq(listingPhotos.id, id));
    }
  });
  return { ok: true };
}
