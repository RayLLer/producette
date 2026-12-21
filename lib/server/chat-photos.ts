import 'server-only';
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import { conversations, messagePhotos } from '@/lib/server/db/generated/schema';
import type { Viewer } from '@/lib/server/auth';
import { supabaseAdmin } from '@/lib/server/supabase-admin';
import { ImageRejected, processChatPhoto, type ImageRejectReason } from '@/lib/server/image-processing';
import { JOB_BATCH_SIZE, type Job } from '@/lib/server/jobs/types';
import {
  CHAT_PHOTO_WIDTHS,
  UNSENT_CHAT_PHOTO_HOURS,
  chatLimit,
  chatPhotoIdFromUpload,
  chatPhotoPath,
  chatUploadPath,
  isAcceptedChatPhoto,
  type ChatPhotoWidth,
} from '@/lib/domain/chat';

// Photos in the chat before the contract (N6 part 2b; decisions of 2026-12-15; docs/chat.md).
// 1. createChatPhotoUpload: the server checks the conversation and issues a signed upload URL to
//    the private bucket photo-uploads at chat/<conversationId>/<uuid>. The browser never chooses
//    the path.
// 2. The browser uploads the original with uploadToSignedUrl.
// 3. processChatPhotoUpload: the server downloads it, removes the metadata with sharp (two WebP
//    widths), stores them in the private bucket chat-files, saves the row (not yet in a message)
//    and deletes the original. One photo per call (function time limit).
// 4. sendMessage (lib/server/chat.ts) attaches the photos to the message in its transaction.
// The photos are seen only through short signed URLs, after checking the viewer is one of the two.

const UPLOADS = 'photo-uploads';
const FILES = 'chat-files';
/** Seconds a signed URL lasts: created on each request of the photo, never stored. */
const SIGNED_URL_SECONDS = 120;

type Conn = Tx | typeof db;

export type ChatPhotoError = 'notFound' | 'paused' | 'typeInvalid' | 'uploadFailed' | ImageRejectReason;

/** The conversation exists and the viewer is one of the two. */
async function conversationOf(viewer: Viewer, conversationId: string, conn: Conn = db) {
  const [c] = await conn.select().from(conversations).where(eq(conversations.id, conversationId));
  if (!c || (c.clientUserId !== viewer.id && c.hostUserId !== viewer.id)) return null;
  return c;
}

/** Step 1: a signed URL to upload one original. */
export async function createChatPhotoUpload(
  viewer: Viewer,
  conversationId: string,
  file: { contentType: string; size: number },
): Promise<{ ok: true; path: string; token: string } | { ok: false; error: ChatPhotoError }> {
  const c = await conversationOf(viewer, conversationId);
  if (!c) return { ok: false, error: 'notFound' };
  // A message with photos counts like any other: no uploads while the chat is paused.
  if (chatLimit(c.messageCount).state === 'paused') return { ok: false, error: 'paused' };
  if (!isAcceptedChatPhoto(file.contentType, file.size)) return { ok: false, error: 'typeInvalid' };

  const path = chatUploadPath(conversationId, randomUUID());
  const { data, error } = await supabaseAdmin().storage.from(UPLOADS).createSignedUploadUrl(path);
  if (error || !data) return { ok: false, error: 'uploadFailed' };
  return { ok: true, path: data.path, token: data.token };
}

/** Step 3: process the uploaded original. The original is deleted whatever happens. */
export async function processChatPhotoUpload(
  viewer: Viewer,
  conversationId: string,
  path: string,
): Promise<{ ok: true; id: string; width: number; height: number } | { ok: false; error: ChatPhotoError }> {
  const photoId = chatPhotoIdFromUpload(conversationId, path);
  if (!photoId) return { ok: false, error: 'notFound' };
  const storage = supabaseAdmin().storage;
  try {
    if (!(await conversationOf(viewer, conversationId))) return { ok: false, error: 'notFound' };

    const { data: original, error: downloadError } = await storage.from(UPLOADS).download(path);
    if (downloadError || !original) return { ok: false, error: 'uploadFailed' };

    let processed;
    try {
      processed = await processChatPhoto(Buffer.from(await original.arrayBuffer()));
    } catch (err) {
      if (err instanceof ImageRejected) return { ok: false, error: err.code };
      throw err;
    }

    const stored: string[] = [];
    for (const v of processed.variants) {
      const target = chatPhotoPath(conversationId, photoId, v.width);
      const { error } = await storage.from(FILES).upload(target, v.buffer, { contentType: 'image/webp', upsert: false });
      if (error) {
        if (stored.length) await storage.from(FILES).remove(stored);
        return { ok: false, error: 'uploadFailed' };
      }
      stored.push(target);
    }
    try {
      await db.insert(messagePhotos).values({
        id: photoId,
        conversationId,
        uploaderUserId: viewer.id,
        width: processed.width,
        height: processed.height,
      });
    } catch (err) {
      await storage.from(FILES).remove(stored); // no row, no files: nothing left without an owner
      throw err;
    }
    return { ok: true, id: photoId, width: processed.width, height: processed.height };
  } finally {
    await storage.from(UPLOADS).remove([path]);
  }
}

/**
 * A short signed URL for one photo, if the viewer may see it: one of the two people, and the
 * photo is in a message (or it's their own photo still waiting to be sent).
 */
export async function chatPhotoUrl(viewer: Viewer, photoId: string, width: ChatPhotoWidth): Promise<string | null> {
  const [row] = await db
    .select({
      conversationId: messagePhotos.conversationId,
      uploader: messagePhotos.uploaderUserId,
      messageId: messagePhotos.messageId,
      clientUserId: conversations.clientUserId,
      hostUserId: conversations.hostUserId,
    })
    .from(messagePhotos)
    .innerJoin(conversations, eq(conversations.id, messagePhotos.conversationId))
    .where(eq(messagePhotos.id, photoId));
  if (!row || (row.clientUserId !== viewer.id && row.hostUserId !== viewer.id)) return null;
  if (!row.messageId && row.uploader !== viewer.id) return null;
  const { data, error } = await supabaseAdmin()
    .storage.from(FILES)
    .createSignedUrl(chatPhotoPath(row.conversationId, photoId, width), SIGNED_URL_SECONDS);
  if (error || !data) return null;
  return data.signedUrl;
}

/**
 * Inside the send transaction: locks the photos and checks they are the sender's, of this
 * conversation and not in a message yet. Returns false if any isn't.
 */
export async function lockUnsentPhotos(tx: Tx, viewer: Viewer, conversationId: string, ids: readonly string[]): Promise<boolean> {
  if (ids.length === 0) return true;
  if (new Set(ids).size !== ids.length) return false;
  const rows = await tx
    .select({ id: messagePhotos.id })
    .from(messagePhotos)
    .where(
      and(
        inArray(messagePhotos.id, [...ids]),
        eq(messagePhotos.conversationId, conversationId),
        eq(messagePhotos.uploaderUserId, viewer.id),
        isNull(messagePhotos.messageId),
      ),
    )
    .for('update');
  return rows.length === ids.length;
}

/** Attaches the locked photos to the message just inserted (same transaction). */
export async function attachPhotos(tx: Tx, messageId: string, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  await tx.update(messagePhotos).set({ messageId }).where(inArray(messagePhotos.id, [...ids]));
}

/**
 * Nightly: deletes processed photos never sent (the person left the composer). One bounded batch
 * with FOR UPDATE SKIP LOCKED; the delete repeats the condition, so a photo sent meanwhile stays.
 * Sent photos are kept as long as the conversation (decision of 2026-12-15).
 */
export async function cleanUnsentChatPhotos(conn: typeof db = db): Promise<number> {
  return conn.transaction(async (tx) => {
    const rows = await tx
      .select({ id: messagePhotos.id, conversationId: messagePhotos.conversationId })
      .from(messagePhotos)
      .where(and(isNull(messagePhotos.messageId), sql`${messagePhotos.createdAt} < now() - make_interval(hours => ${UNSENT_CHAT_PHOTO_HOURS})`))
      .orderBy(asc(messagePhotos.createdAt))
      .limit(JOB_BATCH_SIZE)
      .for('update', { skipLocked: true });
    if (rows.length === 0) return 0;
    const deleted = await tx
      .delete(messagePhotos)
      .where(and(inArray(messagePhotos.id, rows.map((r) => r.id)), isNull(messagePhotos.messageId)))
      .returning({ id: messagePhotos.id, conversationId: messagePhotos.conversationId });
    const paths = deleted.flatMap((r) => CHAT_PHOTO_WIDTHS.map((w) => chatPhotoPath(r.conversationId, r.id, w)));
    // Removing a missing object is a no-op; if Storage fails, the transaction rolls back and the
    // next night tries again.
    if (paths.length) {
      const { error } = await supabaseAdmin().storage.from(FILES).remove(paths);
      if (error) throw new Error('chat_photos_cleanup_failed');
    }
    return deleted.length;
  });
}

export const cleanUnsentChatPhotosJob: Job = {
  name: 'clean-unsent-chat-photos',
  run: () => cleanUnsentChatPhotos(),
};
