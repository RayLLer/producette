import 'server-only';
import { sql } from 'drizzle-orm';
import { db } from '@/lib/server/db';
import { supabaseAdmin } from '@/lib/server/supabase-admin';
import { JOB_BATCH_SIZE, type Job } from './types';

/**
 * An original stays in photo-uploads only between the upload and its processing (seconds).
 * One older than this was never processed (the browser closed, processing failed after the
 * upload): it may carry EXIF and GPS, so it is deleted.
 */
export const ORPHAN_UPLOAD_AFTER_HOURS = 24;

/**
 * Deletes orphan originals from the private bucket photo-uploads, in bounded batches. Deleting
 * through the Storage API is idempotent (removing a missing object is a no-op), so two runs at
 * the same time cannot do harm; no row lock is needed.
 */
export async function cleanOrphanPhotoUploads(): Promise<number> {
  const { rows } = await db.execute<{ name: string }>(sql`
    select name from storage.objects
    where bucket_id = 'photo-uploads'
      and created_at < now() - make_interval(hours => ${ORPHAN_UPLOAD_AFTER_HOURS})
    order by created_at
    limit ${JOB_BATCH_SIZE}
  `);
  if (rows.length === 0) return 0;
  const { error } = await supabaseAdmin().storage.from('photo-uploads').remove(rows.map((r) => r.name));
  if (error) throw new Error('photo_uploads_cleanup_failed');
  return rows.length;
}

export const cleanPhotoUploadsJob: Job = {
  name: 'clean-photo-uploads',
  run: cleanOrphanPhotoUploads,
};
