import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { sql } from 'drizzle-orm';
import type { SupabaseClient } from '@supabase/supabase-js';
import { anonClient, signedIn } from './helpers';
import { db, type Tx } from '@/lib/server/db';
import { createListingDraft, saveListingDraft } from '@/lib/server/listings';
import { createBookingRequest, declineRequest } from '@/lib/server/booking-requests';
import { markConversationRead } from '@/lib/server/chat';
import {
  acceptQuote,
  answerCounter,
  counterQuote,
  expireQuotes,
  listMyQuotes,
  listQuoteCards,
  rejectQuote,
  sendQuote,
  setQuoteFavorite,
  withdrawQuote,
  type SendQuoteInput,
} from '@/lib/server/quotes';
import { getCurrentFeeSettings } from '@/lib/server/site';
import { getPublicListing } from '@/lib/server/public-listings';
import { deadlineScale } from '@/lib/server/deadline-scale';
import { ListingDraftInput } from '@/lib/domain/listings';
import { calculateFees } from '@/lib/domain/fees';
import { counterOfferDueAt, quoteValidUntil } from '@/lib/domain/deadlines';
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

/** Sends the default quote (or `over`) inside the transaction and returns its id. */
async function sent(tx: Tx, over: Partial<SendQuoteInput> = {}): Promise<string> {
  const r = await sendQuote(host(), input(over), tx);
  if (!r.ok) throw new Error(`sendQuote: ${r.error}`);
  return r.id;
}

const statusOf = async (tx: Tx, id: string) => (await rows(tx, sql`select status from public.quotes where id = ${id}`))[0]?.status;

/** The notices of a kind to one person in the last minute, with how many emails each queued. */
const noticesOf = (tx: Tx, userId: string, kind: string) =>
  rows(tx, sql`select n.kind, n.link, n.params, (select count(*)::int from public.email_outbox e where e.dedupe_key = 'notification/' || n.id) as emails
    from public.notifications n where n.user_id = ${userId} and n.kind = ${kind} and n.created_at > now() - interval '1 minute'`);

describe('respuestas del Cliente (7b)', () => {
  it('acepta: queda Aceptada, retira las activas superpuestas (no las de otra fecha) y avisa al Host con email', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const accepted = await sent(tx);
      const otherDay = await sent(tx, { start: at(8) });
      // An overlapping active quote can only exist from before (a new one withdraws them): copied by hand.
      const [copy] = await rows(tx, sql`insert into public.quotes (conversation_id, listing_id, client_user_id, host_user_id, status, title,
          starts_at, ends_at, price_cents, client_fee_cents, client_total_cents, platform_fee_cents, host_net_cents, applied_client_bps,
          applied_platform_bps, validity_days, valid_until, sent_at)
        select conversation_id, listing_id, client_user_id, host_user_id, 'sent', 'Copia superpuesta', starts_at + interval '2 hours',
          ends_at + interval '2 hours', price_cents, client_fee_cents, client_total_cents, platform_fee_cents, host_net_cents,
          applied_client_bps, applied_platform_bps, validity_days, valid_until, sent_at
        from public.quotes where id = ${accepted} returning id`);
      const byHost = await acceptQuote(host(), accepted, tx);
      const ok = await acceptQuote(client(), accepted, tx);
      const again = await acceptQuote(client(), accepted, tx);
      const [row] = await rows(tx, sql`select status, responded_at is not null as responded, closed_at is null as open from public.quotes where id = ${accepted}`);
      return {
        byHost,
        ok,
        again,
        row,
        copy: await statusOf(tx, copy!.id as string),
        otherDay: await statusOf(tx, otherDay),
        notes: await noticesOf(tx, hostId, 'quote-accepted'),
      };
    });
    expect(result).toMatchObject({
      byHost: { ok: false, error: 'notFound' },
      ok: { ok: true },
      again: { ok: false, error: 'notActive' },
      row: { status: 'accepted', responded: true, open: true },
      copy: 'withdrawn',
      otherDay: 'sent',
      notes: [{ link: `/host/messages/${conversationId}`, emails: 1 }],
    });
  });

  it('no acepta si venció, si la publicación se pausó o si el horario ya no está libre', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const late = await sent(tx);
      await tx.execute(sql`update public.quotes set valid_until = now() - interval '1 minute' where id = ${late}`);
      const expired = await acceptQuote(client(), late, tx);
      const blockedId = await sent(tx, { start: at(9) });
      await tx.execute(sql`insert into public.listing_calendar_blocks (listing_id, kind, starts_at, ends_at, blocked_until)
        values (${listingId}, 'manual', ${at(9, 11 * 60).toISOString()}, ${at(9, 12 * 60).toISOString()}, ${at(9, 12 * 60).toISOString()})`);
      const notFree = await acceptQuote(client(), blockedId, tx);
      const pausedId = await sent(tx, { start: at(10) });
      await tx.execute(sql`update public.listings set status = 'paused' where id = ${listingId}`);
      const paused = await acceptQuote(client(), pausedId, tx);
      return { expired, notFree, paused, stillOpen: await statusOf(tx, blockedId) };
    });
    expect(result).toEqual({
      expired: { ok: false, error: 'notActive' },
      notFree: { ok: false, error: 'notFree' },
      paused: { ok: false, error: 'listingUnavailable' },
      stillOpen: 'sent',
    });
  });

  it('rechaza con motivo y nota opcionales; las dos partes los ven y el Host recibe aviso con email', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const withReason = await sent(tx);
      const badReason = await rejectQuote(client(), withReason, { reason: 'budget' as never, note: '' }, tx);
      const byHost = await rejectQuote(host(), withReason, { reason: null, note: '' }, tx);
      const ok = await rejectQuote(client(), withReason, { reason: 'price', note: '  Nuestro presupuesto es de $500.  ' }, tx);
      const [row] = await rows(tx, sql`select status, reject_reason, reject_note, closed_at is not null as closed from public.quotes where id = ${withReason}`);
      const bare = await sent(tx, { start: at(8) });
      await rejectQuote(client(), bare, { reason: null, note: '' }, tx);
      const [bareRow] = await rows(tx, sql`select status, reject_reason, reject_note from public.quotes where id = ${bare}`);
      const notes = await noticesOf(tx, hostId, 'quote-rejected');
      return { badReason, byHost, ok, row, bareRow, notes };
    });
    expect(result).toMatchObject({
      badReason: { ok: false, error: 'reason' },
      byHost: { ok: false, error: 'notFound' },
      ok: { ok: true },
      row: { status: 'rejected', reject_reason: 'price', reject_note: 'Nuestro presupuesto es de $500.', closed: true },
      bareRow: { status: 'rejected', reject_reason: null, reject_note: null },
    });
    expect(result.notes.map((n) => [(n.params as { reason: string }).reason, n.emails]).sort()).toEqual([
      ['none', 1],
      ['price', 1],
    ]);
  });

  it('contraoferta: versión nueva enlazada, a las tasas congeladas, 24 h para el Host, tarjeta en el chat y aviso con email', async () => {
    const now = new Date();
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const original = await sent(tx);
      // The rate changes after the quote: the counter-offer keeps the quote's 10%.
      await tx.execute(sql`update public.profiles set host_fee_bps = 800 where user_id = ${hostId} and segment = 'host'`);
      await tx.execute(sql`update public.conversations set message_count = 7 where id = ${conversationId}`);
      const same = await counterQuote(client(), original, { priceCents: 67500, note: '', clause: '' }, tx, now);
      const byHost = await counterQuote(host(), original, { priceCents: 50000, note: '', clause: '' }, tx, now);
      const ok = await counterQuote(client(), original, { priceCents: 50000, note: ' Nuestro presupuesto es menor ', clause: 'Sin zona de carga.' }, tx, now);
      if (!ok.ok) return { ok };
      const twice = await counterQuote(client(), original, { priceCents: 40000, note: '', clause: '' }, tx, now);
      const [counter] = await rows(tx, sql`select kind, previous_quote_id, version, status, title, starts_at, listing_id, price_cents,
          client_fee_cents, client_total_cents, platform_fee_cents, host_net_cents, applied_platform_bps, note, clause, valid_until, validity_days
        from public.quotes where id = ${ok.id}`);
      const [orig] = await rows(tx, sql`select status, responded_at is not null as responded, closed_at is null as open from public.quotes where id = ${original}`);
      const card = await rows(tx, sql`select sender_user_id, body from public.messages where quote_id = ${ok.id}`);
      const [conv] = await rows(tx, sql`select message_count from public.conversations where id = ${conversationId}`);
      const notes = await noticesOf(tx, hostId, 'quote-countered');
      const higher = await counterQuote(client(), await sent(tx, { start: at(8) }), { priceCents: 70000, note: 'Sumamos una hora', clause: '' }, tx, now);
      return { same, byHost, ok, twice, counter, orig, card, conv, higher, notes, original };
    });
    expect(result).toMatchObject({
      same: { ok: false, error: 'samePrice' },
      byHost: { ok: false, error: 'notFound' },
      ok: { ok: true },
      twice: { ok: false, error: 'notActive' },
      orig: { status: 'countered', responded: true, open: true },
      card: [{ sender_user_id: clientId, body: '' }],
      conv: { message_count: 7 }, // a counter-offer isn't one of the 20 messages
      higher: { ok: true }, // higher or lower (decision of 2026-12-21)
    });
    expect(result.counter).toMatchObject({
      kind: 'counter',
      previous_quote_id: result.original,
      version: 2,
      status: 'sent',
      title: 'Sesión de fotos para catálogo',
      listing_id: listingId,
      price_cents: 50000,
      client_fee_cents: 2500,
      client_total_cents: 52500,
      platform_fee_cents: 5000,
      host_net_cents: 45000,
      applied_platform_bps: 1000,
      note: 'Nuestro presupuesto es menor',
      clause: 'Sin zona de carga.',
      validity_days: null,
    });
    expect(new Date(result.counter!.valid_until as string).getTime()).toBe(counterOfferDueAt(now, at(5), deadlineScale).getTime());
    expect(result.notes).toEqual([{ kind: 'quote-countered', link: `/host/messages/${conversationId}`, params: { title: 'Sesión de fotos para catálogo' }, emails: 1 }]);
  });
});

describe('respuesta del Host a la contraoferta (7b)', () => {
  /** A quote and its counter-offer, inside the transaction. */
  async function countered(tx: Tx, start = at(5)): Promise<string> {
    const original = await sent(tx, { start });
    const r = await counterQuote(client(), original, { priceCents: 50000, note: '', clause: '' }, tx);
    if (!r.ok) throw new Error(`counterQuote: ${r.error}`);
    return r.id;
  }

  it('al abrir el chat queda Vista; la acepta: Aceptada al precio del Cliente y aviso con email', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const counter = await countered(tx);
      await markConversationRead(host(), conversationId, 'host', tx);
      const seen = await statusOf(tx, counter);
      const byClient = await answerCounter(client(), counter, 'accept', tx);
      const ok = await answerCounter(host(), counter, 'accept', tx);
      const again = await answerCounter(host(), counter, 'decline', tx);
      const [row] = await rows(tx, sql`select status, price_cents, closed_at is null as open from public.quotes where id = ${counter}`);
      return { seen, byClient, ok, again, row, notes: await noticesOf(tx, clientId, 'counter-accepted') };
    });
    expect(result).toMatchObject({
      seen: 'viewed',
      byClient: { ok: false, error: 'notFound' },
      ok: { ok: true },
      again: { ok: false, error: 'notActive' },
      row: { status: 'accepted', price_cents: 50000, open: true },
      notes: [{ link: `/account/messages/${conversationId}`, emails: 1 }],
    });
  });

  it('la declina: termina la ronda (la cotización sigue cerrada) y aviso con email', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const counter = await countered(tx);
      const ok = await answerCounter(host(), counter, 'decline', tx);
      const [row] = await rows(tx, sql`select q.status, q.closed_at is not null as closed, p.status as original
        from public.quotes q join public.quotes p on p.id = q.previous_quote_id where q.id = ${counter}`);
      return { ok, row, notes: await noticesOf(tx, clientId, 'counter-declined') };
    });
    expect(result).toMatchObject({
      ok: { ok: true },
      row: { status: 'rejected', closed: true, original: 'countered' },
      notes: [{ emails: 1 }],
    });
  });

  it('vence en 24 h sin respuesta: avisa a las dos partes con email', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const counter = await countered(tx);
      await tx.execute(sql`update public.quotes set valid_until = now() - interval '1 minute' where id = ${counter}`);
      await expireQuotes(new Date(), tx);
      return {
        status: await statusOf(tx, counter),
        client: await noticesOf(tx, clientId, 'counter-expired'),
        host: await noticesOf(tx, hostId, 'counter-expired-host'),
        late: await answerCounter(host(), counter, 'accept', tx),
      };
    });
    expect(result).toMatchObject({
      status: 'expired',
      client: [{ link: `/account/messages/${conversationId}`, emails: 1 }],
      host: [{ link: `/host/messages/${conversationId}`, emails: 1 }],
      late: { ok: false, error: 'notActive' },
    });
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
    const clientReason = await clientClient.from('quotes').select('reject_reason, reject_note').eq('id', sent);
    const forHost = await hostClient.from('quotes').select('id').in('id', [sent, draft]);
    const forOther = await otherClient.from('quotes').select('id').in('id', [sent, draft]);
    const forAnon = await anonClient().from('quotes').select('id').in('id', [sent, draft]);
    expect(forClient.data).toEqual([{ id: sent, price_cents: 60000, client_total_cents: 63000 }]);
    expect(clientHostFee.error?.code).toBe(PERMISSION_DENIED); // column not granted
    expect(clientReason.data).toEqual([{ reject_reason: null, reject_note: null }]); // 7b columns granted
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
    expect(forClient[sent]).toMatchObject({ clientTotalCents: 63000, host: null, canWithdraw: false, canAnswer: true, clientBps: 500, previous: null });
    expect(forClient[committedQuotes[1]!]).toBeUndefined(); // draft
    expect(forHost[sent]).toMatchObject({ host: { platformFeeCents: 6000, hostNetCents: 54000, platformBps: 1000 }, canWithdraw: true, canAnswer: false });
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

describe('Reserva Inmediata (7c)', () => {
  /** A request on the test listing with Reserva Inmediata on, `days` days ahead. */
  const book = (tx: Tx, days: number) => createBookingRequest(client(), { listingId, start: at(days), hours: 4, people: 5, productionTypeKey }, tx);
  const instantOn = (tx: Tx) => tx.execute(sql`update public.listings set instant_book = true where id = ${listingId}`);

  it('desde 10 días y con el Host listo: cotización aceptada a precio de catálogo, solicitud cotizada, tarjeta y aviso al Host', async () => {
    const now = new Date();
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      await instantOn(tx);
      const booked = await createBookingRequest(client(), { listingId, start: at(12), hours: 4, people: 5, productionTypeKey }, tx, now);
      if (!booked.ok || !booked.instantQuoteId) return { booked };
      const id = booked.instantQuoteId;
      const [quote] = await rows(tx, sql`select kind, status, title, price_cents, client_fee_cents, client_total_cents, platform_fee_cents,
        host_net_cents, request_id, responded_at is not null as responded, valid_until from public.quotes where id = ${id}`);
      const lines = await rows(tx, sql`select kind, quantity, unit_cents from public.quote_lines where quote_id = ${id} order by position`);
      const [req] = await rows(tx, sql`select status, responded_at is not null as responded, closed_at is not null as closed from public.booking_requests where id = ${booked.id}`);
      const card = await rows(tx, sql`select sender_user_id, body from public.messages where quote_id = ${id}`);
      const instant = await noticesOf(tx, hostId, 'instant-booking');
      const received = await noticesOf(tx, hostId, 'booking-request-received');
      return { booked, id, quote, lines, req, card, instant, received };
    });
    expect(result.booked).toMatchObject({ ok: true, conversationId });
    const fees = calculateFees({ priceInCents: 67500, settings: await getCurrentFeeSettings(), hostIsFounder: false, clientReferredByThisHost: false, hostFeeBps: 1000 });
    expect(result.quote).toMatchObject({
      kind: 'quote',
      status: 'accepted',
      title: 'Cotizaciones de prueba (RLS)',
      price_cents: 67500, // 4 h × $150 + $75 of cleaning
      client_fee_cents: fees.clientFeeInCents,
      client_total_cents: fees.clientTotalInCents,
      platform_fee_cents: 6750,
      host_net_cents: 60750,
      request_id: (result.booked as { id: string }).id,
      responded: true,
    });
    expect(result.lines).toEqual([
      { kind: 'hours', quantity: 4, unit_cents: 15000 },
      { kind: 'cleaning', quantity: 1, unit_cents: 7500 },
    ]);
    expect(result.req).toEqual({ status: 'quoted', responded: true, closed: true });
    expect(result.card).toEqual([{ sender_user_id: hostId, body: '' }]);
    expect(result.instant).toEqual([
      { kind: 'instant-booking', link: `/host/messages/${conversationId}`, params: expect.objectContaining({ title: 'Cotizaciones de prueba (RLS)' }), emails: 1 },
    ]);
    expect(result.received).toEqual([]);
  });

  it('antes de 10 días, con el cobro sin habilitar o sin Reserva Inmediata: solicitud normal', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      await instantOn(tx);
      const soon = await book(tx, 9);
      await tx.execute(sql`delete from public.booking_requests where listing_id = ${listingId} and client_user_id = ${clientId}`);
      await ready(tx, 'pending');
      const payoutsPending = await book(tx, 12);
      await tx.execute(sql`delete from public.booking_requests where listing_id = ${listingId} and client_user_id = ${clientId}`);
      await ready(tx);
      await tx.execute(sql`update public.listings set instant_book = false where id = ${listingId}`);
      const off = await book(tx, 12);
      const quotes = await rows(tx, sql`select count(*)::int as n from public.quotes where listing_id = ${listingId} and status = 'accepted'`);
      const received = await noticesOf(tx, hostId, 'booking-request-received');
      return { soon, payoutsPending, off, quotes, received: received.length };
    });
    for (const r of [result.soon, result.payoutsPending, result.off]) expect(r).toMatchObject({ ok: true, instantQuoteId: null });
    expect(result.quotes).toEqual([{ n: 0 }]);
    expect(result.received).toBe(3);
  });

  it('la ficha pública ofrece Reserva Inmediata solo con el cobro del Host habilitado', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const off = (await getPublicListing(listingId, 'es', tx))?.instantBook;
      await instantOn(tx);
      const on = (await getPublicListing(listingId, 'es', tx))?.instantBook;
      await ready(tx, 'restricted');
      const restricted = (await getPublicListing(listingId, 'es', tx))?.instantBook;
      return { off, on, restricted };
    });
    expect(result).toEqual({ off: false, on: true, restricted: false });
  });
});

describe('Mis cotizaciones y favoritas (7c)', () => {
  it('una fila por negociación con el estado y el precio de la última versión; la comisión solo para el Host', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const open = await sent(tx);
      const countered = await sent(tx, { start: at(8) });
      const withdrawn = await sent(tx, { start: at(9) });
      // Each step stamps its own time, so the counter-offer is the newest activity.
      const counter = await counterQuote(client(), countered, { priceCents: 60000, note: '', clause: '' }, tx);
      await withdrawQuote(host(), withdrawn, tx);
      const now = new Date();
      const mine = [open, countered, withdrawn];
      const pick = (list: Awaited<ReturnType<typeof listMyQuotes>>) => list.filter((q) => mine.includes(q.id));
      return {
        ids: { open, countered, withdrawn },
        counter,
        asClient: pick(await listMyQuotes(client(), 'client', tx, now)),
        asHost: pick(await listMyQuotes(host(), 'host', tx, now)),
        stranger: (await listMyQuotes(client(), 'host', tx, now)).filter((q) => mine.includes(q.id)),
      };
    });
    expect(result.counter).toMatchObject({ ok: true });
    const { open, countered, withdrawn } = result.ids;
    // Open ones first (newest activity first), then the closed one.
    expect(result.asClient.map((q) => [q.id, q.status])).toEqual([
      [countered, 'countered'],
      [open, 'sent'],
      [withdrawn, 'withdrawn'],
    ]);
    const c = result.asClient.find((q) => q.id === countered)!;
    expect(c).toMatchObject({ countered: true, priceCents: 60000, hostNetCents: null, favorite: false, conversationId });
    expect(c.validUntil).not.toBeNull();
    expect(result.asClient.find((q) => q.id === withdrawn)).toMatchObject({ validUntil: null, countered: false, priceCents: 67500 });
    const h = result.asHost.find((q) => q.id === countered)!;
    expect(h).toMatchObject({ status: 'countered', priceCents: 60000, hostNetCents: 54000, favorite: null });
    expect(result.asHost).toHaveLength(3);
    expect(result.stranger).toEqual([]);
  });

  it('solo el Cliente de la cotización la marca como favorita; no en contraofertas', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const id = await sent(tx);
      const counter = await counterQuote(client(), id, { priceCents: 60000, note: '', clause: '' }, tx);
      const byHost = await setQuoteFavorite(host(), id, true, tx);
      const onCounter = counter.ok ? await setQuoteFavorite(client(), counter.id, true, tx) : null;
      const on = await setQuoteFavorite(client(), id, true, tx);
      const [marked] = await rows(tx, sql`select client_favorite_at is not null as favorite, status from public.quotes where id = ${id}`);
      const listed = (await listMyQuotes(client(), 'client', tx)).find((q) => q.id === id)?.favorite;
      const off = await setQuoteFavorite(client(), id, false, tx);
      const [unmarked] = await rows(tx, sql`select client_favorite_at is not null as favorite from public.quotes where id = ${id}`);
      return { byHost, onCounter, on, marked, listed, off, unmarked };
    });
    expect(result).toMatchObject({
      byHost: { ok: false, error: 'notFound' },
      onCounter: { ok: false, error: 'notFound' },
      on: { ok: true },
      marked: { favorite: true, status: 'countered' },
      listed: true,
      off: { ok: true },
      unmarked: { favorite: false },
    });
  });
});
