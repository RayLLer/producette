import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { anonClient, signedIn } from './helpers';
import { createListingDraft } from '@/lib/server/listings';
import {
  createPhotoUpload,
  deleteListingPhoto,
  listListingPhotos,
  moveListingPhoto,
  processUploadedPhoto,
} from '@/lib/server/photos';
import { cleanOrphanPhotoUploads } from '@/lib/server/jobs/clean-photo-uploads';
import { supabaseAdmin } from '@/lib/server/supabase-admin';
import { MAX_PHOTOS } from '@/lib/domain/photos';

// Listing photos against dev, end to end with Storage: signed upload, processing with sharp,
// public variants without EXIF/GPS, the original deleted, ownership, order, limit and the
// cleanup of orphan originals. Everything it creates is removed in afterAll.
const PERMISSION_DENIED = '42501';
let owner: Client;
let hostClient: SupabaseClient;
let hostId: string;
let otherHostId: string;
let listingId: string;

const host = () => ({ id: hostId, email: undefined });

async function gpsPhoto(): Promise<Buffer> {
  return sharp({ create: { width: 1200, height: 900, channels: 3, background: { r: 30, g: 90, b: 160 } } })
    .withExif({
      IFD0: { Make: 'TestPhone' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '25/1 46/1 3054/100', GPSLongitudeRef: 'W', GPSLongitude: '80/1 11/1 3048/100' },
    })
    .jpeg()
    .toBuffer();
}

/** What the browser does: ask for a signed URL, upload the original, ask to process it. */
async function uploadAndProcess(file: Buffer) {
  const ticket = await createPhotoUpload(host(), listingId, { contentType: 'image/jpeg', size: file.length });
  if (!ticket.ok) throw new Error(ticket.error);
  const { error } = await hostClient.storage
    .from('photo-uploads')
    .uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: 'image/jpeg' });
  if (error) throw error;
  return { path: ticket.path, result: await processUploadedPhoto(host(), listingId, ticket.path) };
}

async function exists(bucket: string, path: string): Promise<boolean> {
  const folder = path.split('/').slice(0, -1).join('/');
  const name = path.split('/').at(-1)!;
  const { data } = await supabaseAdmin().storage.from(bucket).list(folder, { search: name });
  return (data ?? []).some((o) => o.name === name);
}

beforeAll(async () => {
  ({ client: hostClient, userId: hostId } = await signedIn('host1'));
  ({ userId: otherHostId } = await signedIn('fundador1'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
  const draft = await createListingDraft(host(), { kind: 'location', typeKey: 'loft-o-estudio', primaryLocale: 'es', title: 'Fotos de prueba (RLS)' });
  if (!draft.ok) throw new Error(draft.error);
  listingId = draft.id;
});

afterAll(async () => {
  const storage = supabaseAdmin().storage;
  for (const bucket of ['listing-photos', 'photo-uploads']) {
    const { data } = await storage.from(bucket).list(listingId, { limit: 1000 });
    if (data?.length) await storage.from(bucket).remove(data.map((o) => `${listingId}/${o.name}`));
  }
  await owner.query('delete from public.listing_photos where listing_id = $1', [listingId]);
  await owner.query('delete from public.listing_weekly_hours where listing_id = $1', [listingId]);
  await owner.query('delete from public.listings where id = $1', [listingId]);
  await owner.end();
});

describe('subir y procesar una foto', () => {
  it('publica tres anchos sin EXIF ni GPS y borra el original', async () => {
    const { path, result } = await uploadAndProcess(await gpsPhoto());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.photo).toMatchObject({ position: 0, width: 1200, height: 900 });

    for (const url of Object.values(result.photo.src)) {
      const res = await fetch(url);
      expect(res.status).toBe(200);
      const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
      expect(meta.format).toBe('webp');
      expect(meta.exif).toBeUndefined();
    }
    expect(await exists('photo-uploads', path)).toBe(false);
  });

  it('un archivo que no es imagen se rechaza y su original también se borra', async () => {
    const fake = Buffer.from('%PDF-1.7 esto no es una foto');
    const ticket = await createPhotoUpload(host(), listingId, { contentType: 'image/jpeg', size: fake.length });
    if (!ticket.ok) throw new Error(ticket.error);
    await hostClient.storage.from('photo-uploads').uploadToSignedUrl(ticket.path, ticket.token, fake, { contentType: 'image/jpeg' });
    expect(await processUploadedPhoto(host(), listingId, ticket.path)).toEqual({ ok: false, error: 'unsupported' });
    expect(await exists('photo-uploads', ticket.path)).toBe(false);
  });

  it('otro Host no puede subir ni procesar fotos de esta publicación', async () => {
    const other = { id: otherHostId, email: undefined };
    expect(await createPhotoUpload(other, listingId, { contentType: 'image/jpeg', size: 1000 })).toEqual({ ok: false, error: 'notFound' });
    expect(await processUploadedPhoto(other, listingId, `${listingId}/6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f`)).toEqual({
      ok: false,
      error: 'notFound',
    });
    // A path of another listing is refused before touching Storage.
    expect(await processUploadedPhoto(host(), listingId, `00000000-0000-0000-0000-000000000000/6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f`)).toEqual({
      ok: false,
      error: 'notFound',
    });
  });

  it('solo acepta tipos de imagen', async () => {
    expect(await createPhotoUpload(host(), listingId, { contentType: 'application/pdf', size: 1000 })).toEqual({ ok: false, error: 'typeInvalid' });
  });
});

describe('orden, borrado y tope', () => {
  it('reordena y al borrar no deja huecos; las variantes se borran del bucket', { timeout: 90_000 }, async () => {
    await uploadAndProcess(await gpsPhoto());
    await uploadAndProcess(await gpsPhoto());
    let photos = await listListingPhotos(listingId);
    expect(photos.map((p) => p.position)).toEqual([0, 1, 2]);
    const [a, b, c] = photos.map((p) => p.id);

    await moveListingPhoto(host(), listingId, c!, -1);
    photos = await listListingPhotos(listingId);
    expect(photos.map((p) => p.id)).toEqual([a, c, b]);

    expect(await deleteListingPhoto(host(), listingId, a!)).toEqual({ ok: true });
    photos = await listListingPhotos(listingId);
    expect(photos.map((p) => [p.id, p.position])).toEqual([
      [c, 0],
      [b, 1],
    ]);
    expect(await exists('listing-photos', `${listingId}/${a}-800.webp`)).toBe(false);
  });

  it(`no pasa de ${MAX_PHOTOS} fotos`, async () => {
    const current = (await listListingPhotos(listingId)).length;
    // Fill up with rows only (no files needed to test the limit); removed in afterAll.
    for (let i = current; i < MAX_PHOTOS; i++) {
      await owner.query(
        'insert into public.listing_photos (id, listing_id, position, width, height) values (gen_random_uuid(), $1, $2, 10, 10)',
        [listingId, i],
      );
    }
    expect(await createPhotoUpload(host(), listingId, { contentType: 'image/jpeg', size: 1000 })).toEqual({ ok: false, error: 'tooMany' });
  });
});

describe('RLS de listing_photos', () => {
  it('las fotos de un borrador solo las ve su Host; el navegador no escribe', async () => {
    const own = await hostClient.from('listing_photos').select('id').eq('listing_id', listingId);
    expect((own.data ?? []).length).toBeGreaterThan(0);
    const anon = await anonClient().from('listing_photos').select('id').eq('listing_id', listingId);
    expect(anon.data).toEqual([]);
    const insert = await hostClient
      .from('listing_photos')
      .insert({ id: crypto.randomUUID(), listing_id: listingId, position: 99, width: 1, height: 1 });
    expect(insert.error?.code).toBe(PERMISSION_DENIED);
  });
});

describe('limpieza de originales huérfanos', () => {
  it('borra los originales de más de 24 horas que nadie procesó', async () => {
    const orphan = `${listingId}/${crypto.randomUUID()}`;
    const { error } = await supabaseAdmin().storage.from('photo-uploads').upload(orphan, await gpsPhoto(), { contentType: 'image/jpeg' });
    expect(error).toBeNull();
    await owner.query(`update storage.objects set created_at = now() - interval '25 hours' where bucket_id = 'photo-uploads' and name = $1`, [orphan]);
    expect(await cleanOrphanPhotoUploads()).toBeGreaterThanOrEqual(1);
    expect(await exists('photo-uploads', orphan)).toBe(false);
  });
});
