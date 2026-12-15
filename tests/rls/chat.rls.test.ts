import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { sql } from 'drizzle-orm';
import type { SupabaseClient } from '@supabase/supabase-js';
import { anonClient, signedIn } from './helpers';
import { db, type Tx } from '@/lib/server/db';
import type { PanelViewer } from '@/lib/server/auth';
import { getBlockedConversation, listBlockedQueue, markBlocksReviewed, markConversationRead, openConversationFromListing, sendMessage } from '@/lib/server/chat';
import { createListingDraft, saveListingDraft } from '@/lib/server/listings';
import { ListingDraftInput } from '@/lib/domain/listings';

// Chat against dev (N6 part 2a; decisions of 2026-12-15). The rules run in rolled-back
// transactions, so nothing stays in dev; what the browser may read, and who receives a private
// Realtime channel, is checked on rows committed by the owner connection and deleted afterwards.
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
let hostClient: SupabaseClient;
let clientClient: SupabaseClient;
let otherClient: SupabaseClient;
let hostId: string;
let clientId: string;
let otherId: string;
let reviewer: PanelViewer;
let conversationId: string;
let listingId: string;
const committedMessages: string[] = [];
const host = () => ({ id: hostId, email: undefined });
const client = () => ({ id: clientId, email: undefined });
const other = () => ({ id: otherId, email: undefined });
const rows = async (tx: Tx, query: ReturnType<typeof sql>) => (await tx.execute(query)).rows as Record<string, unknown>[];

async function publishedListing(): Promise<string> {
  const draft = await createListingDraft(host(), { kind: 'location', typeKey: 'loft-o-estudio', primaryLocale: 'es', title: 'Chat de prueba (RLS)' });
  if (!draft.ok) throw new Error(draft.error);
  await saveListingDraft(
    host(),
    draft.id,
    ListingDraftInput.parse({ primaryLocale: 'es', titleEs: 'Chat de prueba (RLS)', descriptionEs: 'Descripción.', hourlyPrice: '150', minHours: '3', capacity: '20' }),
    {
      zoneKey: 'wynwood',
      serviceZones: [],
      coversAllMiami: false,
      featureKeys: [],
      location: { address: '250 NW 23rd St, Miami', lat: 25.8005, lng: -80.1994 },
      weeklyHours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, startMinute: 8 * 60, durationMinutes: 12 * 60 })),
    },
  );
  await owner.query(`update public.listings set status = 'published', published_at = now() where id = $1`, [draft.id]);
  return draft.id;
}

/** A committed message inserted by the owner (bypasses the server), for the RLS and Realtime checks. */
async function committedMessage(body: string): Promise<string> {
  const res = await owner.query(`insert into public.messages (conversation_id, sender_user_id, body) values ($1, $2, $3) returning id`, [conversationId, hostId, body]);
  committedMessages.push(res.rows[0].id);
  return res.rows[0].id;
}

/** Joins the private channel of the conversation; resolves with the status and what arrives. */
async function listen(supabase: SupabaseClient, topic: string) {
  await supabase.realtime.setAuth();
  const received: Record<string, unknown>[] = [];
  const channel = supabase.channel(topic, { config: { private: true } }).on('broadcast', { event: 'message' }, ({ payload }) => {
    received.push(payload as Record<string, unknown>);
  });
  const status = await new Promise<string>((resolve) => {
    const timer = setTimeout(() => resolve('TIMED_OUT'), 10_000);
    channel.subscribe((s, err) => {
      if (s === 'SUBSCRIBED' || s === 'CHANNEL_ERROR') {
        clearTimeout(timer);
        resolve(err ? `${s}: ${err.message}` : s);
      }
    });
  });
  return { status, received, close: () => supabase.removeChannel(channel) };
}

beforeAll(async () => {
  ({ client: hostClient, userId: hostId } = await signedIn('host1'));
  ({ client: clientClient, userId: clientId } = await signedIn('cliente1'));
  ({ client: otherClient, userId: otherId } = await signedIn('cliente2'));
  const { userId: soporteId } = await signedIn('soporte1');
  reviewer = { id: soporteId, email: undefined, role: 'soporte' };
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
  const conv = await owner.query(
    `insert into public.conversations (client_user_id, host_user_id) values ($1, $2)
     on conflict (client_user_id, host_user_id) do update set last_activity_at = now() returning id`,
    [clientId, hostId],
  );
  conversationId = conv.rows[0].id;
  listingId = await publishedListing();
});

afterAll(async () => {
  if (committedMessages.length) await owner.query('delete from public.messages where id = any($1)', [committedMessages]);
  await owner.query(
    `delete from public.conversations c where c.id = $1
       and not exists (select 1 from public.booking_requests r where r.conversation_id = c.id)
       and not exists (select 1 from public.messages m where m.conversation_id = c.id)`,
    [conversationId],
  );
  if (listingId) {
    for (const table of ['listing_photos', 'listing_locations', 'listing_weekly_hours', 'listing_calendar_blocks', 'listing_rankings']) {
      await owner.query(`delete from public.${table} where listing_id = $1`, [listingId]);
    }
    await owner.query('delete from public.listings where id = $1', [listingId]);
  }
  await owner.end();
});

describe('enviar un mensaje', () => {
  it('lo guarda, sube el contador y la otra persona recibe campana y email solo con el primero sin leer', async () => {
    const result = await rolledBack(async (tx) => {
      await tx.execute(sql`update public.conversations set message_count = 0, client_last_read_at = null, host_last_read_at = null where id = ${conversationId}`);
      const first = await sendMessage(client(), conversationId, '  Hola, ¿el espacio tiene carga?  ', tx);
      const second = await sendMessage(client(), conversationId, 'Somos 25 personas.', tx);
      const notesBeforeRead = await rows(tx, sql`select n.id, n.link, n.params, n.read_at, (select count(*)::int from public.email_outbox e where e.dedupe_key = 'notification/' || n.id) as emails
        from public.notifications n where n.user_id = ${hostId} and n.kind = 'chat-message' and n.created_at > now() - interval '1 minute'`);
      const outbox = (status: string) =>
        rows(tx, sql`select e.status, e.skip_reason, extract(epoch from e.next_attempt_at - now())::int as wait from public.email_outbox e
          join public.notifications n on e.dedupe_key = 'notification/' || n.id
          where n.user_id = ${hostId} and n.kind = 'chat-message' and n.created_at > now() - interval '1 minute' and e.status = ${status}`);
      const emailBeforeRead = await outbox('pending');
      await markConversationRead(host(), conversationId, 'host', tx);
      const emailAfterRead = await outbox('skipped');
      const notesAfterRead = await rows(tx, sql`select read_at from public.notifications where user_id = ${hostId} and kind = 'chat-message' and created_at > now() - interval '1 minute'`);
      // In one transaction now() doesn't move: the read mark equals the earlier messages' time, so they count as read.
      const third = await sendMessage(client(), conversationId, '¿Hay estacionamiento?', tx);
      const notesAfterThird = await rows(tx, sql`select id from public.notifications where user_id = ${hostId} and kind = 'chat-message' and created_at > now() - interval '1 minute'`);
      const [conversation] = await rows(tx, sql`select message_count from public.conversations where id = ${conversationId}`);
      return { first, second, third, notesBeforeRead, notesAfterRead, notesAfterThird, conversation, emailBeforeRead, emailAfterRead };
    });
    expect(result.first).toMatchObject({ ok: true, messageCount: 1, message: { body: 'Hola, ¿el espacio tiene carga?', masked: false } });
    expect(result.second).toMatchObject({ ok: true, messageCount: 2 });
    expect(result.third).toMatchObject({ ok: true, messageCount: 3 });
    expect(result.conversation).toEqual({ message_count: 3 });
    expect(result.notesBeforeRead).toHaveLength(1); // the second message was part of the same unread burst
    expect(result.notesBeforeRead[0]).toMatchObject({ link: `/host/messages/${conversationId}`, emails: 1, read_at: null });
    expect(result.notesAfterRead.every((n) => n.read_at !== null)).toBe(true); // reading the chat clears its bell
    // The email waits 10 minutes and is dropped when the conversation is read before it goes out.
    expect(result.emailBeforeRead).toEqual([{ status: 'pending', skip_reason: null, wait: 600 }]);
    expect(result.emailAfterRead).toEqual([{ status: 'skipped', skip_reason: 'read_in_app', wait: 600 }]);
    expect(result.notesAfterThird).toHaveLength(2); // a new burst after reading
  });

  it('tapa los datos de contacto, cuenta el mensaje y guarda el original solo para el panel', async () => {
    const result = await rolledBack(async (tx) => {
      await tx.execute(sql`update public.conversations set message_count = 0 where id = ${conversationId}`);
      const sent = await sendMessage(client(), conversationId, 'Escríbeme al 305 555 1234 o a ana@mail.com. Te lo dejo en $1,500', tx);
      const blocks = sent.ok
        ? await rows(tx, sql`select original_body, kinds, sender_user_id from public.message_blocks where message_id = ${sent.message.id}`)
        : [];
      return { sent, blocks };
    });
    expect(result.sent).toMatchObject({ ok: true, messageCount: 1, message: { body: 'Escríbeme al ••• o a •••. Te lo dejo en $1,500', masked: true } });
    expect(result.blocks).toEqual([
      { original_body: 'Escríbeme al 305 555 1234 o a ana@mail.com. Te lo dejo en $1,500', kinds: ['phone', 'email'], sender_user_id: clientId },
    ]);
  });

  it('el mensaje 20 pasa con aviso y el 21 se rechaza', async () => {
    const result = await rolledBack(async (tx) => {
      await tx.execute(sql`update public.conversations set message_count = 19 where id = ${conversationId}`);
      const twentieth = await sendMessage(host(), conversationId, 'Último antes de la cotización.', tx);
      const twentyFirst = await sendMessage(client(), conversationId, '¿Y ahora?', tx);
      return { twentieth, twentyFirst };
    });
    expect(result.twentieth).toMatchObject({ ok: true, messageCount: 20 });
    expect(result.twentyFirst).toEqual({ ok: false, error: 'paused' });
  });

  it('solo las dos personas escriben, y nunca un mensaje vacío', async () => {
    const result = await rolledBack(async (tx) => ({
      stranger: await sendMessage(other(), conversationId, 'Hola', tx),
      missing: await sendMessage(client(), '00000000-0000-4000-8000-000000000000', 'Hola', tx),
      empty: await sendMessage(client(), conversationId, '   ', tx),
      tooLong: await sendMessage(client(), conversationId, 'x'.repeat(2001), tx),
    }));
    expect(result).toEqual({
      stranger: { ok: false, error: 'notFound' },
      missing: { ok: false, error: 'notFound' },
      empty: { ok: false, error: 'empty' },
      tooLong: { ok: false, error: 'tooLong' },
    });
  });

  it('un mensaje del Host dentro del plazo responde las solicitudes abiertas; uno del Cliente no', async () => {
    const result = await rolledBack(async (tx) => {
      const insert = (hours: number) =>
        rows(
          tx,
          sql`insert into public.booking_requests (conversation_id, listing_id, client_user_id, host_user_id, starts_at, ends_at, people, production_type_key, response_due_at)
            values (${conversationId}, ${listingId}, ${clientId}, ${hostId}, now() + interval '7 days', now() + interval '7 days 3 hours', 8, 'fotografia', now() + make_interval(hours => ${hours}))
            returning id`,
        );
      const [open] = await insert(24);
      await sendMessage(client(), conversationId, '¿Me confirmas?', tx);
      const [afterClient] = await rows(tx, sql`select responded_at from public.booking_requests where id = ${open!.id}`);
      await sendMessage(host(), conversationId, 'Sí, está libre.', tx);
      const [afterHost] = await rows(tx, sql`select responded_at, status from public.booking_requests where id = ${open!.id}`);
      return { afterClient, afterHost };
    });
    expect(result.afterClient).toEqual({ responded_at: null });
    expect(result.afterHost!.responded_at).not.toBeNull();
    expect(result.afterHost!.status).toBe('open'); // answered, still open until quoted, declined or its date
  });
});

describe('Contactar al Host', () => {
  it('abre la conversación de la pareja desde una publicación pública, nunca la propia', async () => {
    const result = await rolledBack(async (tx) => {
      const unverified = await openConversationFromListing(client(), listingId, tx);
      await tx.execute(sql`update public.accounts set identity_verified_at = now() where id = ${hostId}`);
      return {
        unverified,
        opened: await openConversationFromListing(client(), listingId, tx),
        own: await openConversationFromListing(host(), listingId, tx),
      };
    });
    expect(result.unverified).toEqual({ ok: false, error: 'notFound' });
    expect(result.opened).toEqual({ ok: true, id: conversationId }); // the same conversation as the requests
    expect(result.own).toEqual({ ok: false, error: 'own' });
  });
});

describe('qué lee el navegador', () => {
  it('las dos personas leen los mensajes; nadie más, y nadie los escribe desde el navegador', async () => {
    const id = await committedMessage('Mensaje de prueba (RLS)');
    const forClient = await clientClient.from('messages').select('id, body').eq('id', id);
    const forHost = await hostClient.from('messages').select('id').eq('id', id);
    const forOther = await otherClient.from('messages').select('id').eq('id', id);
    const forAnon = await anonClient().from('messages').select('id').eq('id', id);
    expect(forClient.data).toEqual([{ id, body: 'Mensaje de prueba (RLS)' }]);
    expect(forHost.data).toHaveLength(1);
    expect(forOther.data).toEqual([]);
    expect(forAnon.error?.code).toBe(PERMISSION_DENIED);

    const insert = await clientClient.from('messages').insert({ conversation_id: conversationId, sender_user_id: clientId, body: 'Sin filtro' });
    const update = await hostClient.from('messages').update({ body: 'Cambiado' }).eq('id', id);
    const counter = await clientClient.from('conversations').update({ message_count: 0 }).eq('id', conversationId);
    expect(insert.error?.code).toBe(PERMISSION_DENIED);
    expect(update.error?.code).toBe(PERMISSION_DENIED);
    expect(counter.error?.code).toBe(PERMISSION_DENIED);
  });

  it('el registro de bloqueos no se lee desde el navegador', async () => {
    const forClient = await clientClient.from('message_blocks').select('id').limit(1);
    const forAnon = await anonClient().from('message_blocks').select('id').limit(1);
    expect(forClient.error?.code).toBe(PERMISSION_DENIED);
    expect(forAnon.error?.code).toBe(PERMISSION_DENIED);
  });
});

describe('Realtime: canal privado conversation:<id>', () => {
  it('las dos personas lo reciben; otra persona no puede unirse', async () => {
    const topic = `conversation:${conversationId}`;
    const clientSide = await listen(clientClient, topic);
    const otherSide = await listen(otherClient, topic);
    try {
      expect(clientSide.status).toBe('SUBSCRIBED');
      expect(otherSide.status).toMatch(/^CHANNEL_ERROR: Unauthorized/);
      const id = await committedMessage('Llega sin recargar (RLS)');
      await expect.poll(() => clientSide.received.map((p) => p.id), { timeout: 10_000 }).toContain(id);
      expect(clientSide.received.find((p) => p.id === id)).toMatchObject({ body: 'Llega sin recargar (RLS)', senderUserId: hostId, masked: false });
      expect(otherSide.received).toEqual([]);
    } finally {
      await clientSide.close();
      await otherSide.close();
    }
  });
});

describe('panel: Mensajes bloqueados', () => {
  it('la conversación entra en la cola con el cuarto bloqueo, sale al revisarla y vuelve con uno nuevo', async () => {
    const result = await rolledBack(async (tx) => {
      await tx.execute(sql`update public.conversations set message_count = 0 where id = ${conversationId}`);
      await tx.execute(sql`update public.message_blocks set reviewed_at = now(), reviewed_by = ${reviewer.id} where conversation_id = ${conversationId} and reviewed_at is null`);
      const inQueue = async () => (await listBlockedQueue(tx)).some((q) => q.conversationId === conversationId);
      const pending = async () => (await listBlockedQueue(tx)).find((q) => q.conversationId === conversationId)?.unreviewed ?? 0;
      const before = await rows(tx, sql`select count(*)::int as n from public.message_blocks where conversation_id = ${conversationId}`);
      const existing = before[0]!.n as number;
      const block = (text: string) => sendMessage(client(), conversationId, text, tx);
      let queuedAt: number | null = null;
      for (let i = 1; i <= 4; i++) {
        await block(`Por WhatsApp, intento ${i}`);
        if (queuedAt === null && (await inQueue())) queuedAt = existing + i;
      }
      const detail = await getBlockedConversation(conversationId, tx);
      const reviewed = await markBlocksReviewed(reviewer, conversationId, 'Bloqueos correctos: insiste con WhatsApp.', tx);
      const again = await markBlocksReviewed(reviewer, conversationId, 'Otra vez', tx);
      const afterReview = await inQueue();
      const audit = await rows(tx, sql`select action, reason, actor_role from public.audit_log where entity_type = 'conversation' and entity_id = ${conversationId} order by created_at desc limit 1`);
      await block('Mi instagram es este');
      return { queuedAt, existing, detail, reviewed, again, afterReview, audit, backInQueue: await inQueue(), pendingNow: await pending() };
    });
    expect(result.queuedAt).toBe(Math.max(4, result.existing + 1)); // more than 3 blocks
    expect(result.detail!.canReview).toBe(true);
    // In one transaction every block has the same created_at: look it up by its text, not its position.
    expect(result.detail!.blocks.find((b) => b.originalBody === 'Por WhatsApp, intento 4')).toMatchObject({
      sender: 'client',
      shownBody: 'Por •••, intento 4',
      kinds: ['app'],
    });
    expect(result.reviewed).toMatchObject({ ok: true });
    expect(result.again).toEqual({ ok: false, error: 'nothingToReview' });
    expect(result.afterReview).toBe(false);
    expect(result.audit).toEqual([{ action: 'chat.blocks.review', reason: 'Bloqueos correctos: insiste con WhatsApp.', actor_role: 'soporte' }]);
    expect(result.backInQueue).toBe(true);
    expect(result.pendingNow).toBe(1);
  });
});
