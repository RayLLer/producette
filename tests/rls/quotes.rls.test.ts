import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { sql } from 'drizzle-orm';
import type { SupabaseClient } from '@supabase/supabase-js';
import { anonClient, signedIn } from './helpers';
import { db, type Tx } from '@/lib/server/db';
import { createListingDraft, saveListingDraft } from '@/lib/server/listings';
import { createBookingRequest, declineRequest } from '@/lib/server/booking-requests';
import { markConversationRead } from '@/lib/server/chat';
import { expireQuotes, listQuoteCards, sendQuote, withdrawQuote, type SendQuoteInput } from '@/lib/server/quotes';
import { getCurrentFeeSettings } from '@/lib/server/site';
import { deadlineScale } from '@/lib/server/deadline-scale';
import { ListingDraftInput } from '@/lib/domain/listings';
import { calculateFees } from '@/lib/domain/fees';
import { quoteValidUntil } from '@/lib/domain/deadlines';
import { addDays, calendarDateIn, wallClockToInstant } from '@/lib/domain/time-zone';

// Quotes against dev (N7 part 7a; decisions of 2026-12-21). The rules run in rolled-back
// transactions (the Host's verification and payout account are set inside them too), so nothing
// stays in dev. What the browser may read, and the Realtime status event, are checked on rows
// committed by the owner connection and deleted afterwards.
const PERMISSION_DENIED = '42501';
const HOUR = 3_600_000;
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
let conversationId: string;
let listingId: string;
let productionTypeKey: string;
const committedQuotes: string[] = [];
const host = () => ({ id: hostId, email: undefined });
const client = () => ({ id: clientId, email: undefined });
const rows = async (tx: Tx, query: ReturnType<typeof sql>) => (await tx.execute(query)).rows as Record<string, unknown>[];

/** 10:00 am in Miami, `days` days from now (the listing is open 08:00–20:00 every day). */
const at = (days: number, minute = 10 * 60) => wallClockToInstant(addDays(calendarDateIn(new Date()), days), minute);

/** Identity verified, payout account active, a 10% rate and no referral: inside the transaction. */
async function ready(tx: Tx, transfers = 'active') {
  await tx.execute(sql`update public.accounts set identity_verified_at = now() where id = ${hostId}`);
  await tx.execute(sql`update public.accounts set referred_by_host_id = null where id = ${clientId}`);
  await tx.execute(sql`update public.profiles set host_fee_bps = 1000 where user_id = ${hostId} and segment = 'host'`);
  await tx.execute(sql`insert into public.host_stripe_accounts (user_id, stripe_account_id, transfers_status)
    values (${hostId}, 'acct_rls_quotes', ${transfers})
    on conflict (user_id) do update set transfers_status = excluded.transfers_status`);
}

const input = (over: Partial<SendQuoteInput> = {}): SendQuoteInput => ({
  conversationId,
  requestId: null,
  listingId,
  start: at(5),
  hours: 4,
  title: 'Sesión de fotos para catálogo',
  lines: [
    { kind: 'hours', description: '', quantity: 4, unitCents: 15000 },
    { kind: 'cleaning', description: '', quantity: 1, unitCents: 7500 },
  ],
  clause: 'Incluye la zona de carga.',
  validityDays: 7,
  ...over,
});

beforeAll(async () => {
  ({ client: hostClient, userId: hostId } = await signedIn('host1'));
  ({ client: clientClient, userId: clientId } = await signedIn('cliente1'));
  ({ client: otherClient } = await signedIn('cliente2'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
  const conv = await owner.query(
    `insert into public.conversations (client_user_id, host_user_id) values ($1, $2)
     on conflict (client_user_id, host_user_id) do update set last_activity_at = now() returning id`,
    [clientId, hostId],
  );
  conversationId = conv.rows[0].id;
  productionTypeKey = (await owner.query('select key from public.production_types where active order by sort_order limit 1')).rows[0].key;

  const draft = await createListingDraft(host(), { kind: 'location', typeKey: 'loft-o-estudio', primaryLocale: 'es', title: 'Cotizaciones de prueba (RLS)' });
  if (!draft.ok) throw new Error(draft.error);
  listingId = draft.id;
  await saveListingDraft(
    host(),
    draft.id,
    ListingDraftInput.parse({
      primaryLocale: 'es',
      titleEs: 'Cotizaciones de prueba (RLS)',
      descriptionEs: 'Descripción.',
      hourlyPrice: '150',
      minHours: '3',
      dailyPrice: '1000',
      cleaningFee: '75',
      capacity: '20',
    }),
    {
      zoneKey: 'wynwood',
      serviceZones: [],
      coversAllMiami: false,
      featureKeys: [],
      location: { address: '250 NW 23rd St, Miami', lat: 25.8005, lng: -80.1994 },
      weeklyHours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, startMinute: 8 * 60, durationMinutes: 12 * 60 })),
    },
  );
  await owner.query(`update public.listings set status = 'published', published_at = now() where id = $1`, [listingId]);
});

afterAll(async () => {
  if (committedQuotes.length) {
    await owner.query('delete from public.messages where quote_id = any($1)', [committedQuotes]);
    await owner.query('delete from public.quote_lines where quote_id = any($1)', [committedQuotes]);
    await owner.query('delete from public.quotes where id = any($1)', [committedQuotes]);
  }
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

describe('enviar una cotización', () => {
  it('sin identidad verificada o sin cuenta de cobro habilitada no se envía', async () => {
    const result = await rolledBack(async (tx) => {
      await tx.execute(sql`update public.accounts set identity_verified_at = null where id = ${hostId}`);
      const notVerified = await sendQuote(host(), input(), tx);
      await ready(tx, 'pending');
      const payoutsPending = await sendQuote(host(), input(), tx);
      await ready(tx, 'restricted');
      const payoutsRestricted = await sendQuote(host(), input(), tx);
      return { notVerified, payoutsPending, payoutsRestricted };
    });
    expect(result).toEqual({
      notVerified: { ok: false, error: 'notVerified' },
      payoutsPending: { ok: false, error: 'payoutsNotReady' },
      payoutsRestricted: { ok: false, error: 'payoutsNotReady' },
    });
  });

  it('desde el chat: montos congelados, líneas, tarjeta en el chat, contador a 0 y aviso con email', async () => {
    const now = new Date();
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      await tx.execute(sql`update public.conversations set message_count = 20 where id = ${conversationId}`);
      const sent = await sendQuote(host(), input(), tx, now);
      if (!sent.ok) return { sent };
      const [quote] = await rows(tx, sql`select status, title, price_cents, client_fee_cents, client_total_cents, platform_fee_cents, host_net_cents,
        applied_client_bps, applied_platform_bps, clause, valid_until, validity_days, request_id from public.quotes where id = ${sent.id}`);
      const lines = await rows(tx, sql`select position, kind, quantity, unit_cents from public.quote_lines where quote_id = ${sent.id} order by position`);
      const card = await rows(tx, sql`select sender_user_id, body, quote_id from public.messages where quote_id = ${sent.id}`);
      const [conversation] = await rows(tx, sql`select message_count from public.conversations where id = ${conversationId}`);
      const notes = await rows(tx, sql`select n.kind, n.link, n.params, (select count(*)::int from public.email_outbox e where e.dedupe_key = 'notification/' || n.id) as emails
        from public.notifications n where n.user_id = ${clientId} and n.kind = 'quote-received' and n.created_at > now() - interval '1 minute'`);
      return { sent, quote, lines, card, conversation, notes };
    });
    expect(result.sent).toMatchObject({ ok: true });
    const fees = calculateFees({ priceInCents: 67500, settings: await getCurrentFeeSettings(), hostIsFounder: false, clientReferredByThisHost: false, hostFeeBps: 1000 });
    expect(result.quote).toMatchObject({
      status: 'sent',
      title: 'Sesión de fotos para catálogo',
      price_cents: 67500,
      client_fee_cents: fees.clientFeeInCents,
      client_total_cents: fees.clientTotalInCents,
      platform_fee_cents: 6750,
      host_net_cents: 60750,
      applied_platform_bps: 1000,
      clause: 'Incluye la zona de carga.',
      validity_days: 7,
      request_id: null,
    });
    expect(new Date(result.quote!.valid_until as string).getTime()).toBe(quoteValidUntil(now, at(5), deadlineScale, 7).getTime());
    expect(result.lines).toEqual([
      { position: 0, kind: 'hours', quantity: 4, unit_cents: 15000 },
      { position: 1, kind: 'cleaning', quantity: 1, unit_cents: 7500 },
    ]);
    expect(result.card).toEqual([{ sender_user_id: hostId, body: '', quote_id: (result.sent as { id: string }).id }]);
    expect(result.conversation).toEqual({ message_count: 0 }); // a quote reopens a paused chat
    expect(result.notes).toEqual([
      { kind: 'quote-received', link: `/account/messages/${conversationId}`, params: expect.objectContaining({ title: 'Sesión de fotos para catálogo' }), emails: 1 },
    ]);
  });

  it('desde una solicitud: usa sus horas, la marca cotizada y cuenta como respuesta', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const request = await createBookingRequest(client(), { listingId, start: at(6), hours: 5, people: 12, productionTypeKey }, tx);
      if (!request.ok) return { request };
      // Listing, start and hours sent by the browser are ignored: they come from the request.
      const sent = await sendQuote(host(), input({ requestId: request.id, start: at(9), hours: 2, lines: [{ kind: 'hours', description: '', quantity: 5, unitCents: 15000 }] }), tx);
      if (!sent.ok) return { request, sent };
      const [quote] = await rows(tx, sql`select starts_at, ends_at, people, production_type_key, request_id from public.quotes where id = ${sent.id}`);
      const [req] = await rows(tx, sql`select status, responded_at is not null as responded, closed_at is not null as closed from public.booking_requests where id = ${request.id}`);
      const again = await sendQuote(host(), input({ requestId: request.id }), tx);
      return { request, sent, quote, req, again };
    });
    expect(result.sent).toMatchObject({ ok: true });
    expect(new Date(result.quote!.starts_at as string).getTime()).toBe(at(6).getTime());
    expect(new Date(result.quote!.ends_at as string).getTime()).toBe(at(6).getTime() + 5 * HOUR);
    expect(result.quote).toMatchObject({ people: 12, production_type_key: productionTypeKey, request_id: (result.request as { id: string }).id });
    expect(result.req).toEqual({ status: 'quoted', responded: true, closed: true });
    expect(result.again).toEqual({ ok: false, error: 'requestClosed' });
  });

  it('otra para la misma publicación y horario superpuesto retira la anterior; otra fecha no', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const first = await sendQuote(host(), input(), tx);
      const overlapping = await sendQuote(host(), input({ start: new Date(at(5).getTime() + 2 * HOUR) }), tx);
      const otherDay = await sendQuote(host(), input({ start: at(8) }), tx);
      const ids = [first, overlapping, otherDay].map((r) => (r.ok ? r.id : null));
      const statuses = await rows(tx, sql`select id, status from public.quotes where id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`);
      const byId = Object.fromEntries(statuses.map((r) => [r.id, r.status]));
      return ids.map((id) => byId[id as string]);
    });
    expect(result).toEqual(['withdrawn', 'sent', 'sent']);
  });

  it('rechaza: otro Host, total menor a $1, horario cerrado u ocupado, muy cerca, publicación pausada, solicitud cerrada', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const notHost = await sendQuote(client(), input(), tx);
      const belowMinimum = await sendQuote(host(), input({ lines: [{ kind: 'hours', description: '', quantity: 1, unitCents: 99 }] }), tx);
      const discountTooBig = await sendQuote(
        host(),
        input({ lines: [{ kind: 'hours', description: '', quantity: 1, unitCents: 5000 }, { kind: 'discount', description: 'Promo', quantity: 1, unitCents: 5000 }] }),
        tx,
      );
      const closedHours = await sendQuote(host(), input({ start: at(5, 18 * 60), hours: 4 }), tx); // ends at 22:00, closes at 20:00
      const halfHour = HOUR / 2;
      const tooSoon = await sendQuote(host(), input({ start: new Date(Math.ceil((Date.now() + 30 * HOUR) / halfHour) * halfHour) }), tx);
      const request = await createBookingRequest(client(), { listingId, start: at(7), hours: 4, people: 3, productionTypeKey }, tx);
      if (!request.ok) return { request };
      await declineRequest(host(), request.id, tx);
      const requestClosed = await sendQuote(host(), input({ requestId: request.id }), tx);
      await tx.execute(sql`update public.listings set status = 'paused' where id = ${listingId}`);
      const paused = await sendQuote(host(), input(), tx);
      return { notHost, belowMinimum, discountTooBig, closedHours, tooSoon, requestClosed, paused };
    });
    expect(result).toEqual({
      notHost: { ok: false, error: 'notFound' },
      belowMinimum: { ok: false, error: 'belowMinimum' },
      discountTooBig: { ok: false, error: 'belowMinimum' },
      closedHours: { ok: false, error: 'notFree' },
      tooSoon: { ok: false, error: 'tooSoon' },
      requestClosed: { ok: false, error: 'requestClosed' },
      paused: { ok: false, error: 'listingUnavailable' },
    });
  });
});

describe('después de enviarla', () => {
  it('el Cliente la abre y queda Vista; la tarjeta de cada parte muestra lo suyo', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const sent = await sendQuote(host(), input(), tx);
      if (!sent.ok) return { sent };
      await markConversationRead(client(), conversationId, 'client', tx);
      const [quote] = await rows(tx, sql`select status, viewed_at is not null as seen from public.quotes where id = ${sent.id}`);
      return { sent, quote };
    });
    expect(result.quote).toEqual({ status: 'viewed', seen: true });
  });

  it('solo el Host la retira, y solo mientras está activa; el Cliente recibe el aviso', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const sent = await sendQuote(host(), input(), tx);
      if (!sent.ok) return { sent };
      const byClient = await withdrawQuote(client(), sent.id, tx);
      const byHost = await withdrawQuote(host(), sent.id, tx);
      const again = await withdrawQuote(host(), sent.id, tx);
      const [quote] = await rows(tx, sql`select status from public.quotes where id = ${sent.id}`);
      const notes = await rows(tx, sql`select (select count(*)::int from public.email_outbox e where e.dedupe_key = 'notification/' || n.id) as emails
        from public.notifications n where n.user_id = ${clientId} and n.kind = 'quote-withdrawn' and n.created_at > now() - interval '1 minute'`);
      return { byClient, byHost, again, quote, notes };
    });
    expect(result).toMatchObject({
      byClient: { ok: false, error: 'notFound' },
      byHost: { ok: true },
      again: { ok: false, error: 'notActive' },
      quote: { status: 'withdrawn' },
      notes: [{ emails: 0 }], // bell only
    });
  });

  it('vence en su fecha (sweep)', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const sent = await sendQuote(host(), input(), tx);
      if (!sent.ok) return { sent };
      await tx.execute(sql`update public.quotes set valid_until = now() - interval '1 minute' where id = ${sent.id}`);
      const expired = await expireQuotes(new Date(), tx);
      const [quote] = await rows(tx, sql`select status, closed_at is not null as closed from public.quotes where id = ${sent.id}`);
      const notes = await rows(tx, sql`select n.user_id, n.kind, n.link, n.params->>'title' as title,
          (select count(*)::int from public.email_outbox e where e.dedupe_key = 'notification/' || n.id) as emails
        from public.notifications n where n.kind in ('quote-expired', 'quote-expired-host') and n.user_id in (${clientId}, ${hostId})
          and n.created_at > now() - interval '1 minute'
        order by n.kind`);
      const again = await expireQuotes(new Date(), tx); // a second sweep finds nothing to do
      const [repeat] = await rows(tx, sql`select count(*)::int as n from public.notifications
        where kind in ('quote-expired', 'quote-expired-host') and user_id in (${clientId}, ${hostId}) and created_at > now() - interval '1 minute'`);
      return { expired, quote, notes, again, repeat };
    });
    expect(result.expired).toBeGreaterThanOrEqual(1);
    expect(result.quote).toEqual({ status: 'expired', closed: true });
    // Both sides, bell and email (decision of 2026-12-21).
    expect(result.notes).toEqual([
      { user_id: clientId, kind: 'quote-expired', link: `/account/messages/${conversationId}`, title: 'Sesión de fotos para catálogo', emails: 1 },
      { user_id: hostId, kind: 'quote-expired-host', link: `/host/messages/${conversationId}`, title: 'Sesión de fotos para catálogo', emails: 1 },
    ]);
    expect(result.again).toBe(0);
    expect(result.repeat).toEqual({ n: 2 });
  });
});

/** A committed quote inserted by the owner (bypasses the server), for the RLS and Realtime checks. */
async function committedQuote(status: 'sent' | 'draft'): Promise<string> {
  const res = await owner.query(
    `insert into public.quotes (conversation_id, listing_id, client_user_id, host_user_id, status, title, starts_at, ends_at,
       price_cents, client_fee_cents, client_total_cents, platform_fee_cents, host_net_cents, applied_client_bps, applied_platform_bps,
       validity_days, valid_until, sent_at)
     values ($1, $2, $3, $4, $5, 'Cotización de prueba (RLS)', now() + interval '5 days', now() + interval '5 days 4 hours',
       60000, 3000, 63000, 6000, 54000, 500, 1000, 7, $6, $7) returning id`,
    [conversationId, listingId, clientId, hostId, status, status === 'draft' ? null : new Date(Date.now() + 86_400_000), status === 'draft' ? null : new Date()],
  );
  const id = res.rows[0].id as string;
  committedQuotes.push(id);
  await owner.query(`insert into public.quote_lines (quote_id, position, kind, quantity, unit_cents) values ($1, 0, 'hours', 4, 15000)`, [id]);
  return id;
}

describe('qué lee el navegador', () => {
  it('el Cliente lee las enviadas, sin la comisión ni el neto del Host; el borrador no; nadie más', async () => {
    const sent = await committedQuote('sent');
    const draft = await committedQuote('draft');
    const forClient = await clientClient.from('quotes').select('id, price_cents, client_total_cents').in('id', [sent, draft]);
    const clientHostFee = await clientClient.from('quotes').select('platform_fee_cents').eq('id', sent);
    const forHost = await hostClient.from('quotes').select('id').in('id', [sent, draft]);
    const forOther = await otherClient.from('quotes').select('id').in('id', [sent, draft]);
    const forAnon = await anonClient().from('quotes').select('id').in('id', [sent, draft]);
    expect(forClient.data).toEqual([{ id: sent, price_cents: 60000, client_total_cents: 63000 }]);
    expect(clientHostFee.error?.code).toBe(PERMISSION_DENIED); // column not granted
    expect((forHost.data ?? []).map((r) => r.id).sort()).toEqual([sent, draft].sort());
    expect(forOther.data).toEqual([]);
    expect(forAnon.error?.code).toBe(PERMISSION_DENIED);

    const clientLines = await clientClient.from('quote_lines').select('quote_id').in('quote_id', [sent, draft]);
    expect(clientLines.data).toEqual([{ quote_id: sent }]);
    const otherLines = await otherClient.from('quote_lines').select('quote_id').in('quote_id', [sent, draft]);
    expect(otherLines.data).toEqual([]);
  });

  it('nadie escribe cotizaciones ni líneas desde el navegador', async () => {
    const sent = committedQuotes[0]!;
    const accept = await clientClient.from('quotes').update({ status: 'accepted' }).eq('id', sent);
    const price = await hostClient.from('quotes').update({ price_cents: 100 }).eq('id', sent);
    const line = await hostClient.from('quote_lines').insert({ quote_id: sent, position: 1, kind: 'extra', description: 'x', quantity: 1, unit_cents: 1 });
    expect(accept.error?.code).toBe(PERMISSION_DENIED);
    expect(price.error?.code).toBe(PERMISSION_DENIED);
    expect(line.error?.code).toBe(PERMISSION_DENIED);
  });

  it('la tarjeta del Cliente no trae la comisión ni el neto; la del Host sí', async () => {
    const sent = committedQuotes[0]!;
    const forClient = await listQuoteCards(client(), 'client', conversationId);
    const forHost = await listQuoteCards(host(), 'host', conversationId);
    expect(forClient[sent]).toMatchObject({ clientTotalCents: 63000, host: null, canWithdraw: false });
    expect(forClient[committedQuotes[1]!]).toBeUndefined(); // draft
    expect(forHost[sent]).toMatchObject({ host: { platformFeeCents: 6000, hostNetCents: 54000, platformBps: 1000 }, canWithdraw: true });
  });
});

describe('Realtime: cambio de estado', () => {
  it('las dos partes reciben el id y el estado nuevo en el canal de la conversación', async () => {
    const sent = committedQuotes[0]!;
    await clientClient.realtime.setAuth();
    const received: Record<string, unknown>[] = [];
    const channel = clientClient
      .channel(`conversation:${conversationId}`, { config: { private: true } })
      .on('broadcast', { event: 'quote' }, ({ payload }) => {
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
    try {
      expect(status).toBe('SUBSCRIBED');
      await owner.query(`update public.quotes set status = 'viewed', viewed_at = now() where id = $1`, [sent]);
      await expect.poll(() => received, { timeout: 10_000 }).toContainEqual({ id: sent, status: 'viewed' });
    } finally {
      await clientClient.removeChannel(channel);
    }
  });
});
