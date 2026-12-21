import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import sharp from 'sharp';
import { sql } from 'drizzle-orm';
import type { SupabaseClient } from '@supabase/supabase-js';
import { anonClient, signedIn } from './helpers';
import { db, type Tx } from '@/lib/server/db';
import { sendMessage } from '@/lib/server/chat';
import { chatPhotoUrl, cleanUnsentChatPhotos, createChatPhotoUpload, processChatPhotoUpload } from '@/lib/server/chat-photos';
import { supabaseAdmin } from '@/lib/server/supabase-admin';
import { CHAT_PHOTO_WIDTHS, MESSAGE_LIMIT, chatPhotoPath, chatUploadPath } from '@/lib/domain/chat';

// Chat photos against dev (N6 part 2b; decisions of 2026-12-15), end to end with Storage: signed
// upload, sharp without EXIF/GPS, the original deleted, who may see a photo, sending (one message
// for all the photos), Realtime and the nightly cleanup. Sends run in rolled-back transactions;
// what is committed (photos, files, messages) is removed in afterAll.
const PERMISSION_DENIED = '42501';
class Rollback extends Error {}
async function rolledBack<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  let result: T | undefined;
  await db
    .transaction(async (tx) => {
      result = await fn(tx);
      throw new Rollback();
    })
    .catch((err) => {
      if (!(err instanceof Rollback)) throw err;
    });
  return result as T;
}

let owner: Client;
let clientClient: SupabaseClient;
let hostClient: SupabaseClient;
let clientId: string;
let hostId: string;
let otherId: string;
let conversationId: string;
const photoIds: string[] = [];
const committedMessages: string[] = [];
const client = () => ({ id: clientId, email: undefined });
const host = () => ({ id: hostId, email: undefined });
const other = () => ({ id: otherId, email: undefined });
const rows = async (tx: Tx, query: ReturnType<typeof sql>) => (await tx.execute(query)).rows as Record<string, unknown>[];

async function gpsPhoto(width = 1200, height = 900): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: { r: 200, g: 120, b: 40 } } })
    .withExif({
      IFD0: { Make: 'TestPhone' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '25/1 46/1 3054/100', GPSLongitudeRef: 'W', GPSLongitude: '80/1 11/1 3048/100' },
    })
    .jpeg()
    .toBuffer();
}

/** What the browser does: ask for a signed URL, upload the original, ask to process it. */
async function uploadAndProcess(file: Buffer, as = client(), supabase = clientClient) {
  const ticket = await createChatPhotoUpload(as, conversationId, { contentType: 'image/jpeg', size: file.length });
  if (!ticket.ok) throw new Error(ticket.error);
  const { error } = await supabase.storage.from('photo-uploads').uploadToSignedUrl(ticket.path, ticket.token, file, { contentType: 'image/jpeg' });
  if (error) throw error;
  const result = await processChatPhotoUpload(as, conversationId, ticket.path);
  if (result.ok) photoIds.push(result.id);
  return { path: ticket.path, result };
}

async function exists(bucket: string, path: string): Promise<boolean> {
  const folder = path.split('/').slice(0, -1).join('/');
  const name = path.split('/').at(-1)!;
  const { data } = await supabaseAdmin().storage.from(bucket).list(folder, { search: name });
  return (data ?? []).some((o) => o.name === name);
}

async function messageCount(): Promise<number> {
  const res = await owner.query('select message_count from public.conversations where id = $1', [conversationId]);
  return res.rows[0].message_count;
}

/** Joins the private channel of the conversation; resolves once subscribed. */
async function listen(supabase: SupabaseClient) {
  await supabase.realtime.setAuth();
  const received: Record<string, unknown>[] = [];
  const channel = supabase.channel(`conversation:${conversationId}`, { config: { private: true } }).on('broadcast', { event: 'message' }, ({ payload }) => {
    received.push(payload as Record<string, unknown>);
  });
  const status = await new Promise<string>((resolve) => {
    const timer = setTimeout(() => resolve('TIMED_OUT'), 10_000);
    channel.subscribe((s) => {
      if (s === 'SUBSCRIBED' || s === 'CHANNEL_ERROR') {
        clearTimeout(timer);
        resolve(s);
      }
    });
  });
  return { status, received, close: () => supabase.removeChannel(channel) };
}

beforeAll(async () => {
  ({ client: clientClient, userId: clientId } = await signedIn('cliente2'));
  ({ client: hostClient, userId: hostId } = await signedIn('host1'));
  ({ userId: otherId } = await signedIn('cliente1'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
  const conv = await owner.query(
    `insert into public.conversations (client_user_id, host_user_id) values ($1, $2)
     on conflict (client_user_id, host_user_id) do update set last_activity_at = now() returning id`,
    [clientId, hostId],
  );
  conversationId = conv.rows[0].id;
});

afterAll(async () => {
  if (photoIds.length) {
    await owner.query('delete from public.message_photos where id = any($1)', [photoIds]);
    await supabaseAdmin()
      .storage.from('chat-files')
      .remove(photoIds.flatMap((id) => CHAT_PHOTO_WIDTHS.map((w) => chatPhotoPath(conversationId, id, w))));
  }
  if (committedMessages.length) await owner.query('delete from public.messages where id = any($1)', [committedMessages]);
  await owner.query(
    `delete from public.conversations c where c.id = $1
       and not exists (select 1 from public.booking_requests r where r.conversation_id = c.id)
       and not exists (select 1 from public.messages m where m.conversation_id = c.id)`,
    [conversationId],
  );
  await owner.end();
});

describe('subir y procesar una foto del chat', () => {
  it('guarda dos anchos en WebP sin EXIF ni GPS en el bucket privado y borra el original', async () => {
    const { path, result } = await uploadAndProcess(await gpsPhoto());
    expect(result).toMatchObject({ ok: true, width: 1200, height: 900 });
    if (!result.ok) return;

    for (const [width, expected] of [
      [400, 400],
      [1600, 1200], // never enlarged
    ] as const) {
      const url = await chatPhotoUrl(client(), result.id, width);
      expect(url).toContain('/object/sign/chat-files/'); // signed, never a public URL
      const res = await fetch(url!);
      expect(res.status).toBe(200);
      const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
      expect(meta).toMatchObject({ format: 'webp', width: expected });
      expect(meta.exif).toBeUndefined();
    }
    expect(await exists('photo-uploads', path)).toBe(false);
  });

  it('antes de enviarla solo la ve quien la subió', async () => {
    const id = photoIds[0]!;
    expect(await chatPhotoUrl(host(), id, 400)).toBeNull();
    expect(await chatPhotoUrl(other(), id, 400)).toBeNull();
  });

  it('un archivo que no es imagen se rechaza y su original también se borra', async () => {
    const fake = Buffer.from('%PDF-1.7 esto no es una foto');
    const ticket = await createChatPhotoUpload(client(), conversationId, { contentType: 'image/jpeg', size: fake.length });
    if (!ticket.ok) throw new Error(ticket.error);
    await clientClient.storage.from('photo-uploads').uploadToSignedUrl(ticket.path, ticket.token, fake, { contentType: 'image/jpeg' });
    expect(await processChatPhotoUpload(client(), conversationId, ticket.path)).toEqual({ ok: false, error: 'unsupported' });
    expect(await exists('photo-uploads', ticket.path)).toBe(false);
  });

  it('solo las dos personas suben, solo tipos de imagen y nunca con el chat en pausa', async () => {
    const jpeg = { contentType: 'image/jpeg', size: 1000 };
    expect(await createChatPhotoUpload(other(), conversationId, jpeg)).toEqual({ ok: false, error: 'notFound' });
    expect(await createChatPhotoUpload(client(), conversationId, { contentType: 'application/pdf', size: 1000 })).toEqual({ ok: false, error: 'typeInvalid' });
    expect(await createChatPhotoUpload(client(), conversationId, { contentType: 'image/jpeg', size: 10 * 1024 * 1024 + 1 })).toEqual({
      ok: false,
      error: 'typeInvalid',
    });
    // A path outside this conversation is refused before touching Storage.
    const foreign = chatUploadPath('00000000-0000-4000-8000-000000000000', crypto.randomUUID());
    expect(await processChatPhotoUpload(client(), conversationId, foreign)).toEqual({ ok: false, error: 'notFound' });
    expect(await processChatPhotoUpload(other(), conversationId, chatUploadPath(conversationId, crypto.randomUUID()))).toEqual({
      ok: false,
      error: 'notFound',
    });

    const before = await messageCount();
    await owner.query('update public.conversations set message_count = $2 where id = $1', [conversationId, MESSAGE_LIMIT]);
    try {
      expect(await createChatPhotoUpload(client(), conversationId, jpeg)).toEqual({ ok: false, error: 'paused' });
    } finally {
      await owner.query('update public.conversations set message_count = $2 where id = $1', [conversationId, before]);
    }
  });
});

describe('enviar fotos', () => {
  it('un mensaje con fotos cuenta como uno; solo con fotos también vale', async () => {
    const id = photoIds[0]!;
    const result = await rolledBack(async (tx) => {
      await tx.execute(sql`update public.conversations set message_count = ${MESSAGE_LIMIT - 1} where id = ${conversationId}`);
      const sent = await sendMessage(client(), conversationId, '', tx, undefined, [id]);
      const attached = sent.ok ? await rows(tx, sql`select message_id from public.message_photos where id = ${id}`) : [];
      const again = await sendMessage(client(), conversationId, 'Otra vez', tx, undefined, [id]);
      return { sent, attached, again };
    });
    expect(result.sent).toMatchObject({ ok: true, messageCount: MESSAGE_LIMIT, message: { body: '', photoIds: [id], masked: false } });
    expect(result.attached).toEqual([{ message_id: result.sent.ok ? result.sent.message.id : null }]);
    expect(result.again).toEqual({ ok: false, error: 'paused' }); // the 20th message was the one with the photo
  });

  it('el pie de foto pasa por el filtro', async () => {
    const id = photoIds[0]!;
    const sent = await rolledBack(async (tx) => {
      await tx.execute(sql`update public.conversations set message_count = 0 where id = ${conversationId}`);
      return sendMessage(client(), conversationId, 'Llámame al 305 555 1234', tx, undefined, [id]);
    });
    expect(sent).toMatchObject({ ok: true, message: { body: 'Llámame al •••', masked: true, photoIds: [id] } });
  });

  it('rechaza fotos ajenas, ya enviadas, repetidas, inexistentes o de más', async () => {
    const id = photoIds[0]!;
    const result = await rolledBack(async (tx) => {
      await tx.execute(sql`update public.conversations set message_count = 0 where id = ${conversationId}`);
      const notYours = await sendMessage(host(), conversationId, 'Mira', tx, undefined, [id]);
      const repeated = await sendMessage(client(), conversationId, 'Mira', tx, undefined, [id, id]);
      const missing = await sendMessage(client(), conversationId, 'Mira', tx, undefined, [crypto.randomUUID()]);
      const tooMany = await sendMessage(client(), conversationId, 'Mira', tx, undefined, Array.from({ length: 6 }, () => crypto.randomUUID()));
      await sendMessage(client(), conversationId, 'Primera vez', tx, undefined, [id]);
      const alreadySent = await sendMessage(client(), conversationId, 'Segunda vez', tx, undefined, [id]);
      return { notYours, repeated, missing, tooMany, alreadySent };
    });
    expect(result).toEqual({
      notYours: { ok: false, error: 'photosInvalid' },
      repeated: { ok: false, error: 'photosInvalid' },
      missing: { ok: false, error: 'photosInvalid' },
      tooMany: { ok: false, error: 'tooManyPhotos' },
      alreadySent: { ok: false, error: 'photosInvalid' },
    });
  });
});

describe('una vez enviada', () => {
  it('la ven las dos personas y nadie más; el aviso en tiempo real trae sus ids', async () => {
    const { result } = await uploadAndProcess(await gpsPhoto(600, 800));
    if (!result.ok) throw new Error(result.error);
    const hostSide = await listen(hostClient);
    try {
      expect(hostSide.status).toBe('SUBSCRIBED');
      // Committed by the owner (the server's send is covered above in rolled-back transactions).
      const res = await owner.query(
        `insert into public.messages (conversation_id, sender_user_id, body, photo_ids) values ($1, $2, '', $3) returning id`,
        [conversationId, clientId, [result.id]],
      );
      const messageId = res.rows[0].id as string;
      committedMessages.push(messageId);
      await owner.query('update public.message_photos set message_id = $2 where id = $1', [result.id, messageId]);
      await expect.poll(() => hostSide.received.map((p) => p.id), { timeout: 10_000 }).toContain(messageId);
      expect(hostSide.received.find((p) => p.id === messageId)).toMatchObject({ body: '', photoIds: [result.id] });
    } finally {
      await hostSide.close();
    }
    expect(await chatPhotoUrl(host(), result.id, 1600)).toContain('/object/sign/chat-files/');
    expect(await chatPhotoUrl(client(), result.id, 400)).toContain('/object/sign/chat-files/');
    expect(await chatPhotoUrl(other(), result.id, 400)).toBeNull();
  });

  it('el navegador no lee ni la tabla de fotos ni el bucket', async () => {
    const id = photoIds.at(-1)!;
    const forClient = await clientClient.from('message_photos').select('id').limit(1);
    const forAnon = await anonClient().from('message_photos').select('id').limit(1);
    expect(forClient.error?.code).toBe(PERMISSION_DENIED);
    expect(forAnon.error?.code).toBe(PERMISSION_DENIED);

    const path = chatPhotoPath(conversationId, id, 400);
    const download = await clientClient.storage.from('chat-files').download(path);
    const signed = await hostClient.storage.from('chat-files').createSignedUrl(path, 60);
    const upload = await clientClient.storage.from('chat-files').upload(`${conversationId}/${crypto.randomUUID()}-400.webp`, Buffer.from('x'), {
      contentType: 'image/webp',
    });
    expect(download.error).not.toBeNull();
    expect(signed.error).not.toBeNull();
    expect(upload.error).not.toBeNull();
  });
});

describe('limpieza nocturna', () => {
  it('borra las fotos sin enviar de más de 24 horas y sus archivos; las enviadas se quedan', async () => {
    const { result } = await uploadAndProcess(await gpsPhoto(500, 500));
    if (!result.ok) throw new Error(result.error);
    const sent = photoIds.at(-2)!; // attached to a message in the previous test
    await owner.query(`update public.message_photos set created_at = now() - interval '25 hours' where id = any($1)`, [[result.id, sent]]);

    expect(await cleanUnsentChatPhotos()).toBeGreaterThanOrEqual(1);
    const left = await owner.query('select id from public.message_photos where id = any($1)', [[result.id, sent]]);
    expect(left.rows.map((r) => r.id)).toEqual([sent]);
    for (const w of CHAT_PHOTO_WIDTHS) {
      expect(await exists('chat-files', chatPhotoPath(conversationId, result.id, w))).toBe(false);
      expect(await exists('chat-files', chatPhotoPath(conversationId, sent, w))).toBe(true);
    }
  });
});
