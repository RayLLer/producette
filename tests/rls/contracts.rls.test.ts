import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { Client } from 'pg';
import { sql } from 'drizzle-orm';
import type { SupabaseClient } from '@supabase/supabase-js';
import { anonClient, signedIn } from './helpers';
import { db, type Tx } from '@/lib/server/db';
import { createListingDraft, saveListingDraft, type ListingDetailsInput } from '@/lib/server/listings';
import { createBookingRequest } from '@/lib/server/booking-requests';
import { acceptQuote, answerCounter, counterQuote, sendQuote, type SendQuoteInput } from '@/lib/server/quotes';
import {
  contractPdfUrl,
  expireContracts,
  generateContractPdf,
  getContractView,
  recordInstantConsent,
  signContractAsHost,
} from '@/lib/server/contracts';
import { handlePaymentIntentEvent, settleDuePayments, startClientPayment } from '@/lib/server/payments';
import { stripe } from '@/lib/server/stripe';
import type { IncomingStripeEvent } from '@/lib/server/stripe/dispatch';
import type Stripe from 'stripe';
import { supabaseAdmin } from '@/lib/server/supabase-admin';
import { deadlineScale } from '@/lib/server/deadline-scale';
import { ListingDraftInput } from '@/lib/domain/listings';
import { contractDeadlines } from '@/lib/domain/deadlines';
import { CONTRACT_TEMPLATE_VERSION } from '@/lib/domain/contract-template';
import { addDays, calendarDateIn, wallClockToInstant } from '@/lib/domain/time-zone';

// Contracts against dev (N8 part 8a; decisions of 2026-12-28). The rules run in rolled-back
// transactions (the Host's verification, payout account and identity check are set inside them),
// so nothing stays in dev; the one PDF uploaded to the private bucket is removed at the end. What
// the browser may read, and the Realtime contract event, are checked on rows committed by the
// owner connection and deleted afterwards.
const PERMISSION_DENIED = '42501';
const HOUR = 3_600_000;
const IP = '203.0.113.7';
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
let conversationId: string;
let listingId: string;
let productionTypeKey: string;
const uploadedPdfs: string[] = [];
/** PaymentIntents created in the Stripe sandbox: the ones still open are canceled at the end. */
const intents: string[] = [];
const host = () => ({ id: hostId, email: undefined });
const client = () => ({ id: clientId, email: undefined });
const other = () => ({ id: otherId, email: undefined });
const rows = async (tx: Tx, query: ReturnType<typeof sql>) => (await tx.execute(query)).rows as Record<string, unknown>[];

/** 10:00 am in Miami, `days` days from now (the listing is open 08:00–20:00 every day). */
const at = (days: number, minute = 10 * 60) => wallClockToInstant(addDays(calendarDateIn(new Date()), days), minute);

const details: ListingDetailsInput = {
  zoneKey: 'wynwood',
  serviceZones: [],
  coversAllMiami: false,
  featureKeys: [],
  location: { address: '250 NW 23rd St, Miami', lat: 25.8005, lng: -80.1994 },
  weeklyHours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, startMinute: 8 * 60, durationMinutes: 12 * 60 })),
};
const draftInput = (over: Record<string, string> = {}) =>
  ListingDraftInput.parse({
    primaryLocale: 'es',
    titleEs: 'Contratos de prueba (RLS)',
    descriptionEs: 'Descripción.',
    hourlyPrice: '150',
    minHours: '3',
    dailyPrice: '1000',
    cleaningFee: '75',
    capacity: '20',
    ...over,
  });

/** Identity verified, payout account active, a 10% rate and no referral: inside the transaction. */
async function ready(tx: Tx) {
  await tx.execute(sql`update public.accounts set identity_verified_at = now(), preferred_locale = 'es' where id = ${hostId}`);
  await tx.execute(sql`update public.accounts set referred_by_host_id = null, preferred_locale = 'es' where id = ${clientId}`);
  await tx.execute(sql`update public.profiles set host_fee_bps = 1000 where user_id = ${hostId} and segment = 'host'`);
  await tx.execute(sql`insert into public.host_stripe_accounts (user_id, stripe_account_id, transfers_status)
    values (${hostId}, 'acct_rls_contracts', 'active')
    on conflict (user_id) do update set transfers_status = excluded.transfers_status`);
}

/** The Host's identity check from Stripe Identity (seed users only have identity_verified_at). */
async function verifiedCheck(tx: Tx, userId = hostId): Promise<string> {
  const [row] = await rows(tx, sql`insert into public.identity_verifications (user_id, status, verified_at)
    values (${userId}, 'verified', now()) returning id`);
  return row!.id as string;
}

const input = (over: Partial<SendQuoteInput> = {}): SendQuoteInput => ({
  conversationId,
  requestId: null,
  listingId,
  start: at(5),
  hours: 4,
  title: 'Rodaje de un comercial',
  lines: [
    { kind: 'hours', description: '', quantity: 4, unitCents: 15000 },
    { kind: 'cleaning', description: '', quantity: 1, unitCents: 7500 },
  ],
  clause: '',
  validityDays: 7,
  ...over,
});

async function sent(tx: Tx, over: Partial<SendQuoteInput> = {}): Promise<string> {
  const r = await sendQuote(host(), input(over), tx);
  if (!r.ok) throw new Error(`sendQuote: ${r.error}`);
  return r.id;
}

/** A quote sent and accepted by the Client: returns the contract's id. */
async function accepted(tx: Tx, over: Partial<SendQuoteInput> = {}, now = new Date()): Promise<string> {
  const r = await acceptQuote(client(), await sent(tx, over), tx, now);
  if (!r.ok) throw new Error(`acceptQuote: ${r.error}`);
  return r.contractId;
}

const contractRow = async (tx: Tx, id: string) => (await rows(tx, sql`select * from public.contracts where id = ${id}`))[0]!;
const quoteStatus = async (tx: Tx, id: string) => (await rows(tx, sql`select status from public.quotes where id = ${id}`))[0]?.status;

/** The notices of a kind to one person in the last minute, with how many emails each queued. */
const noticesOf = (tx: Tx, userId: string, kind: string) =>
  rows(tx, sql`select n.kind, n.link, n.params, (select count(*)::int from public.email_outbox e where e.dedupe_key = 'notification/' || n.id) as emails
    from public.notifications n where n.user_id = ${userId} and n.kind = ${kind} and n.created_at > now() - interval '1 minute'`);

beforeAll(async () => {
  // A pair no other RLS file uses (fundador1 ↔ cliente2): files run in parallel, and these
  // long rolled-back transactions lock the pair's conversation and accounts until they end.
  ({ client: hostClient, userId: hostId } = await signedIn('fundador1'));
  ({ client: clientClient, userId: clientId } = await signedIn('cliente2'));
  ({ client: otherClient, userId: otherId } = await signedIn('cliente1'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
  const conv = await owner.query(
    `insert into public.conversations (client_user_id, host_user_id) values ($1, $2)
     on conflict (client_user_id, host_user_id) do update set last_activity_at = now() returning id`,
    [clientId, hostId],
  );
  conversationId = conv.rows[0].id;
  productionTypeKey = (await owner.query('select key from public.production_types where active order by sort_order limit 1')).rows[0].key;

  const draft = await createListingDraft(host(), { kind: 'location', typeKey: 'loft-o-estudio', primaryLocale: 'es', title: 'Contratos de prueba (RLS)' });
  if (!draft.ok) throw new Error(draft.error);
  listingId = draft.id;
  const saved = await saveListingDraft(host(), draft.id, draftInput(), details);
  if (!saved.ok) throw new Error(saved.error);
  // A 1 h buffer after each booking, the default of a location (N4).
  await owner.query(`update public.listings set status = 'published', published_at = now(), buffer_minutes = 60 where id = $1`, [listingId]);
});

afterAll(async () => {
  for (const id of intents) {
    const pi = await stripe.paymentIntents.retrieve(id);
    if (pi.status !== 'succeeded' && pi.status !== 'canceled') await stripe.paymentIntents.cancel(id);
  }
  if (uploadedPdfs.length) await supabaseAdmin().storage.from('contracts').remove(uploadedPdfs);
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

describe('el contrato nace al aceptar', () => {
  it('bloquea las horas más el margen, fija los plazos de 12 h y 24 h y elige el idioma', async () => {
    const now = new Date();
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      // Different languages: the contract is bilingual (English prevails).
      await tx.execute(sql`update public.accounts set preferred_locale = 'en' where id = ${hostId}`);
      const quoteId = await sent(tx);
      const ok = await acceptQuote(client(), quoteId, tx, now);
      if (!ok.ok) return { ok };
      const c = await contractRow(tx, ok.contractId);
      const [block] = await rows(tx, sql`select kind, starts_at, ends_at, blocked_until from public.listing_calendar_blocks where id = ${c.calendar_block_id as string}`);
      return { ok, quoteId, c, block, quote: await quoteStatus(tx, quoteId) };
    });
    expect(result.ok).toMatchObject({ ok: true, contractId: expect.any(String) });
    const c = result.c!;
    const deadlines = contractDeadlines(now, at(5), deadlineScale);
    expect(c).toMatchObject({
      quote_id: result.quoteId,
      conversation_id: conversationId,
      listing_id: listingId,
      client_user_id: clientId,
      host_user_id: hostId,
      project_id: null,
      status: 'awaiting_host',
      language: 'bilingual',
      template_version: CONTRACT_TEMPLATE_VERSION,
      instant_consent_id: null,
      sha256: null,
      buffer_minutes: 60,
    });
    expect(new Date(c.starts_at as string).getTime()).toBe(at(5).getTime());
    expect(new Date(c.ends_at as string).getTime()).toBe(at(5).getTime() + 4 * HOUR);
    expect(new Date(c.blocked_until as string).getTime()).toBe(at(5).getTime() + 5 * HOUR);
    expect(new Date(c.host_sign_due_at as string).getTime()).toBe(deadlines.hostSignDueAt.getTime());
    expect(new Date(c.expires_at as string).getTime()).toBe(deadlines.expiresAt.getTime());
    expect(result.block).toMatchObject({ kind: 'booking' });
    expect(new Date(result.block!.blocked_until as string).getTime()).toBe(at(5).getTime() + 5 * HOUR);
    // The quote stays Aceptada while the contract is open (Convertida at payment, 8b).
    expect(result.quote).toBe('accepted');
  });

  it('vence las solicitudes abiertas de otros Clientes sobre esas horas y les avisa con email', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const theirs = await createBookingRequest(other(), { listingId, start: at(5, 12 * 60), hours: 3, people: 4, productionTypeKey }, tx);
      await accepted(tx);
      if (!theirs.ok) return { theirs };
      const [req] = await rows(tx, sql`select status, expired_reason, closed_at is not null as closed from public.booking_requests where id = ${theirs.id}`);
      return { theirs, req, notes: await noticesOf(tx, otherId, 'booking-request-slot-taken') };
    });
    expect(result.req).toEqual({ status: 'expired', expired_reason: 'slot_taken', closed: true });
    expect(result.notes).toEqual([
      { kind: 'booking-request-slot-taken', link: '/account/requests', params: { title: 'Contratos de prueba (RLS)' }, emails: 1 },
    ]);
  });

  it('también al aceptar el Host una contraoferta', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const quoteId = await sent(tx);
      const counter = await counterQuote(client(), quoteId, { priceCents: 50000, note: '', clause: '' }, tx);
      if (!counter.ok) return { counter };
      const ok = await answerCounter(host(), counter.id, 'accept', tx);
      const [c] = ok.ok && ok.contractId ? await rows(tx, sql`select quote_id, status from public.contracts where id = ${ok.contractId}`) : [];
      return { counter, ok, c };
    });
    expect(result.ok).toMatchObject({ ok: true, contractId: expect.any(String) });
    expect(result.c).toEqual({ quote_id: (result.counter as { id: string }).id, status: 'awaiting_host' });
  });

  it('si otra reserva ya tomó esas horas no acepta, y no deja ni contrato ni bloqueo', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const [conv] = await rows(tx, sql`insert into public.conversations (client_user_id, host_user_id) values (${otherId}, ${hostId})
        on conflict (client_user_id, host_user_id) do update set last_activity_at = now() returning id`);
      const mine = await sent(tx);
      const theirs = await sent(tx, { conversationId: conv!.id as string, start: at(5, 11 * 60), hours: 2 });
      await acceptQuote(client(), mine, tx);
      const late = await acceptQuote(other(), theirs, tx);
      const [n] = await rows(tx, sql`select count(*)::int as n from public.contracts where quote_id = ${theirs}`);
      return { late, n, theirs: await quoteStatus(tx, theirs) };
    });
    expect(result).toEqual({ late: { ok: false, error: 'notFree' }, n: { n: 0 }, theirs: 'sent' });
  });
});

describe('la firma del Host', () => {
  const sign = (tx: Tx, viewer: { id: string; email: undefined }, id: string, name = 'Ana Pérez', now = new Date()) =>
    signContractAsHost(viewer, id, { name, ip: IP, userAgent: 'vitest' }, tx, now);

  it('con el PDF listo, su nombre completo y su identidad verificada; el Cliente recibe su turno con email', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const id = await accepted(tx);
      const notReady = await sign(tx, host(), id);
      // The PDF, as generateContractPdf leaves it (the real render is checked below).
      await tx.execute(sql`update public.contracts set storage_path = ${`${id}/v1.pdf`}, sha256 = ${'a'.repeat(64)}, pdf_generated_at = now() where id = ${id}`);
      const byClient = await sign(tx, client(), id);
      const oneWord = await sign(tx, host(), id, 'Ana');
      const notVerified = await sign(tx, host(), id);
      const check = await verifiedCheck(tx);
      const ok = await sign(tx, host(), id);
      const again = await sign(tx, host(), id);
      const c = await contractRow(tx, id);
      const signatures = await rows(tx, sql`select party, user_id, method, signed_name, host(ip) as ip, user_agent, identity_verification_id, pdf_sha256
        from public.contract_signatures where contract_id = ${id}`);
      return { id, check, notReady, byClient, oneWord, notVerified, ok, again, c, signatures, notes: await noticesOf(tx, clientId, 'contract-signed-host') };
    });
    expect(result).toMatchObject({
      notReady: { ok: false, error: 'notReady' },
      byClient: { ok: false, error: 'notFound' },
      oneWord: { ok: false, error: 'fullName' },
      notVerified: { ok: false, error: 'notVerified' },
      ok: { ok: true },
      again: { ok: false, error: 'notYourTurn' },
      c: { status: 'awaiting_client', host_signed_at: expect.anything() },
    });
    expect(result.signatures).toEqual([
      {
        party: 'host',
        user_id: hostId,
        method: 'click',
        signed_name: 'Ana Pérez',
        ip: IP,
        user_agent: 'vitest',
        identity_verification_id: result.check,
        pdf_sha256: 'a'.repeat(64),
      },
    ]);
    expect(result.notes).toEqual([
      { kind: 'contract-signed-host', link: `/contracts/${result.id}`, params: { title: 'Rodaje de un comercial' }, emails: 1 },
    ]);
  });

  it('pasadas sus 12 h ya no firma, aunque sweep no haya pasado, y la página lo muestra vencido', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const id = await accepted(tx);
      await verifiedCheck(tx);
      await tx.execute(sql`update public.contracts set storage_path = ${`${id}/v1.pdf`}, sha256 = ${'b'.repeat(64)}, pdf_generated_at = now(),
        host_sign_due_at = now() - interval '1 minute' where id = ${id}`);
      const late = await sign(tx, host(), id);
      const view = await getContractView(host(), id, new Date(), tx);
      return { late, view: { status: view?.status, canSign: view?.canSign } };
    });
    expect(result).toEqual({ late: { ok: false, error: 'expired' }, view: { status: 'expired', canSign: false } });
  });
});

describe('vencimiento (sweep)', () => {
  it('sin la firma del Host: vence, libera las horas, la cotización queda Vencida y avisa a los dos con email', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const id = await accepted(tx);
      const before = await contractRow(tx, id);
      await tx.execute(sql`update public.contracts set host_sign_due_at = now() - interval '1 minute' where id = ${id}`);
      const expired = await expireContracts(new Date(), tx);
      const c = await contractRow(tx, id);
      const [block] = await rows(tx, sql`select count(*)::int as n from public.listing_calendar_blocks where id = ${before.calendar_block_id as string}`);
      // The hours are free again: a new quote for them can be accepted.
      const again = await acceptQuote(client(), await sent(tx), tx);
      return {
        expired,
        c: { status: c.status, expired: c.expired_at !== null, block: c.calendar_block_id },
        block,
        quote: await quoteStatus(tx, before.quote_id as string),
        client: await noticesOf(tx, clientId, 'contract-expired'),
        host: await noticesOf(tx, hostId, 'contract-expired-host'),
        again,
      };
    });
    expect(result.expired).toBeGreaterThanOrEqual(1);
    expect(result).toMatchObject({
      c: { status: 'expired', expired: true, block: null },
      block: { n: 0 },
      quote: 'expired',
      client: [{ link: `/account/messages/${conversationId}`, params: { title: 'Rodaje de un comercial', missing: 'host' }, emails: 1 }],
      host: [{ link: `/host/messages/${conversationId}`, params: { title: 'Rodaje de un comercial', missing: 'host' }, emails: 1 }],
      again: { ok: true },
    });
  });

  it('el Cliente no firma y paga dentro de las 24 h: vence igual, y el aviso dice que faltó el Cliente', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const id = await accepted(tx);
      await tx.execute(sql`update public.contracts set storage_path = ${`${id}/v1.pdf`}, sha256 = ${'c'.repeat(64)}, pdf_generated_at = now(),
        status = 'awaiting_client', host_signed_at = now(), host_sign_due_at = now() - interval '2 minutes',
        expires_at = now() - interval '1 minute' where id = ${id}`);
      await expireContracts(new Date(), tx);
      return { status: (await contractRow(tx, id)).status, host: await noticesOf(tx, hostId, 'contract-expired-host') };
    });
    expect(result).toMatchObject({ status: 'expired', host: [{ params: { missing: 'client' } }] });
  });
});

describe('Reserva Inmediata y el PDF', () => {
  const instantOn = (tx: Tx) => tx.execute(sql`update public.listings set instant_book = true where id = ${listingId}`);

  it('con la plantilla aceptada: contrato al reservar, PDF guardado con su hash y la firma anticipada del Host', async () => {
    const now = new Date();
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      await instantOn(tx);
      const check = await verifiedCheck(tx);
      await recordInstantConsent(tx, hostId, { name: 'Ana Pérez', ip: IP, userAgent: 'vitest' }, now);
      const booked = await createBookingRequest(client(), { listingId, start: at(12), hours: 4, people: 5, productionTypeKey }, tx, now);
      if (!booked.ok || !booked.contractId) return { booked };
      const id = booked.contractId;
      const before = await contractRow(tx, id);
      const instant = await noticesOf(tx, hostId, 'instant-booking');
      const pdf = await generateContractPdf(id, now, tx);
      uploadedPdfs.push(`${id}/v1.pdf`);
      const again = await generateContractPdf(id, now, tx);
      const c = await contractRow(tx, id);
      const signatures = await rows(tx, sql`select party, method, signed_name, host(ip) as ip, identity_verification_id, pdf_sha256, instant_consent_id
        from public.contract_signatures where contract_id = ${id}`);
      const url = await contractPdfUrl(client(), id, tx);
      const foreign = await contractPdfUrl(other(), id, tx);
      return { booked, id, check, before, instant, pdf, again, c, signatures, url, foreign, notes: await noticesOf(tx, clientId, 'contract-signed-host') };
    });
    expect(result.booked).toMatchObject({ ok: true, instantQuoteId: expect.any(String), contractId: expect.any(String) });
    expect(result.before).toMatchObject({ status: 'awaiting_host', instant_consent_id: expect.any(String) });
    expect(result.instant).toEqual([expect.objectContaining({ params: expect.objectContaining({ signed: 'yes' }), emails: 1 })]);
    expect(result).toMatchObject({ pdf: 'generated', again: 'exists' });
    expect(result.c).toMatchObject({ status: 'awaiting_client', storage_path: `${result.id}/v1.pdf`, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(result.signatures).toEqual([
      {
        party: 'host',
        method: 'instant_consent',
        signed_name: 'Ana Pérez',
        ip: IP,
        identity_verification_id: result.check,
        pdf_sha256: result.c!.sha256,
        instant_consent_id: result.before!.instant_consent_id,
      },
    ]);
    expect(result.notes).toEqual([expect.objectContaining({ link: `/contracts/${result.id}`, emails: 1 })]);
    // The stored file is the one hashed, and only the parties get a (short) signed URL.
    const { data, error } = await supabaseAdmin().storage.from('contracts').download(`${result.id}/v1.pdf`);
    expect(error).toBeNull();
    const bytes = Buffer.from(await data!.arrayBuffer());
    expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(result.c!.sha256);
    expect(result.url).toMatch(/\/storage\/v1\/object\/sign\/contracts\//);
    expect(result.foreign).toBeNull();
  }, 60_000);

  it('sin la plantilla aceptada: el contrato espera la firma del Host y el aviso se lo pide', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      await instantOn(tx);
      await verifiedCheck(tx);
      await tx.execute(sql`delete from public.instant_book_consents where host_user_id = ${hostId}`);
      const booked = await createBookingRequest(client(), { listingId, start: at(12), hours: 4, people: 5, productionTypeKey }, tx);
      if (!booked.ok || !booked.contractId) return { booked };
      return { booked, c: await contractRow(tx, booked.contractId), instant: await noticesOf(tx, hostId, 'instant-booking') };
    });
    expect(result.c).toMatchObject({ status: 'awaiting_host', instant_consent_id: null });
    expect(result.instant).toEqual([expect.objectContaining({ params: expect.objectContaining({ signed: 'no' }) })]);
  });

  it('si el margen después choca con otro bloqueo, queda como solicitud normal y no deja nada a medias', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      await instantOn(tx);
      await verifiedCheck(tx);
      await recordInstantConsent(tx, hostId, { name: 'Ana Pérez', ip: IP, userAgent: 'vitest' });
      // 10:00–14:00 is free for the request, but its 1 h buffer runs into this block.
      await tx.execute(sql`insert into public.listing_calendar_blocks (listing_id, kind, starts_at, ends_at, blocked_until)
        values (${listingId}, 'manual', ${at(12, 14 * 60).toISOString()}, ${at(12, 15 * 60).toISOString()}, ${at(12, 15 * 60).toISOString()})`);
      const booked = await createBookingRequest(client(), { listingId, start: at(12), hours: 4, people: 5, productionTypeKey }, tx);
      if (!booked.ok) return { booked };
      const [counts] = await rows(tx, sql`select
        (select count(*)::int from public.quotes where listing_id = ${listingId}) as quotes,
        (select count(*)::int from public.contracts where listing_id = ${listingId}) as contracts,
        (select count(*)::int from public.listing_calendar_blocks where listing_id = ${listingId} and kind = 'booking') as blocks,
        (select status from public.booking_requests where id = ${booked.id}) as request`);
      return { booked, counts, received: (await noticesOf(tx, hostId, 'booking-request-received')).length };
    });
    expect(result.booked).toMatchObject({ ok: true, instantQuoteId: null, contractId: null });
    expect(result.counts).toEqual({ quotes: 0, contracts: 0, blocks: 0, request: 'open' });
    expect(result.received).toBe(1);
  });

  it('activarla en la publicación pide aceptar la plantilla con el nombre completo', async () => {
    const result = await rolledBack(async (tx) => {
      await tx.execute(sql`delete from public.instant_book_consents where host_user_id = ${hostId}`);
      const on = draftInput({ instantBook: 'on' });
      const consent = (name: string) => ({ ...details, instantConsent: { name, ip: IP, userAgent: 'vitest' } });
      const missing = await saveListingDraft(host(), listingId, on, details, tx);
      const oneWord = await saveListingDraft(host(), listingId, on, consent('Ana'), tx);
      const ok = await saveListingDraft(host(), listingId, on, consent('Ana Pérez'), tx);
      const consents = await rows(tx, sql`select template_version, signed_name, host(ip) as ip from public.instant_book_consents where host_user_id = ${hostId}`);
      // Already accepted: saving again needs nothing more.
      const again = await saveListingDraft(host(), listingId, on, details, tx);
      return { missing, oneWord, ok, consents, again };
    });
    expect(result).toEqual({
      missing: { ok: false, error: 'instantConsentRequired' },
      oneWord: { ok: false, error: 'instantConsentName' },
      ok: { ok: true, pendingReview: expect.any(Boolean) },
      consents: [{ template_version: CONTRACT_TEMPLATE_VERSION, signed_name: 'Ana Pérez', ip: IP }],
      again: { ok: true, pendingReview: expect.any(Boolean) },
    });
  });
});

describe('lo que lee el navegador', () => {
  let quoteId: string;
  let contractId: string;

  beforeAll(async () => {
    const start = at(20);
    const q = await owner.query(
      `insert into public.quotes (conversation_id, listing_id, client_user_id, host_user_id, status, title, starts_at, ends_at,
         price_cents, client_fee_cents, client_total_cents, platform_fee_cents, host_net_cents, applied_client_bps, applied_platform_bps,
         validity_days, valid_until, sent_at, responded_at)
       values ($1, $2, $3, $4, 'accepted', 'Contrato visible (RLS)', $5, $6, 60000, 3000, 63000, 6000, 54000, 500, 1000, 7, $5, now(), now())
       returning id`,
      [conversationId, listingId, clientId, hostId, start.toISOString(), new Date(start.getTime() + 4 * HOUR).toISOString()],
    );
    quoteId = q.rows[0].id;
    const c = await owner.query(
      `insert into public.contracts (quote_id, conversation_id, listing_id, client_user_id, host_user_id, starts_at, ends_at, buffer_minutes,
         blocked_until, language, template_version, host_sign_due_at, expires_at)
       values ($1, $2, $3, $4, $5, $6, $7, 60, $8, 'es', $9, now() + interval '12 hours', now() + interval '24 hours') returning id`,
      [
        quoteId,
        conversationId,
        listingId,
        clientId,
        hostId,
        start.toISOString(),
        new Date(start.getTime() + 4 * HOUR).toISOString(),
        new Date(start.getTime() + 5 * HOUR).toISOString(),
        CONTRACT_TEMPLATE_VERSION,
      ],
    );
    contractId = c.rows[0].id;
  });

  afterAll(async () => {
    await owner.query('delete from public.contracts where id = $1', [contractId]);
    await owner.query('delete from public.quotes where id = $1', [quoteId]);
  });

  it('cada parte lee su contrato (sin la ruta del PDF ni el bloqueo); nadie más lo ve', async () => {
    const columns = 'id, quote_id, status, language, sha256, host_sign_due_at, expires_at, project_id';
    const asClient = await clientClient.from('contracts').select(columns).eq('id', contractId);
    const asHost = await hostClient.from('contracts').select(columns).eq('id', contractId);
    const asOther = await otherClient.from('contracts').select(columns).eq('id', contractId);
    const asAnon = await anonClient().from('contracts').select('id').eq('id', contractId);
    expect(asClient.data).toEqual([expect.objectContaining({ id: contractId, quote_id: quoteId, status: 'awaiting_host', project_id: null })]);
    expect(asHost.data).toHaveLength(1);
    expect(asOther.data).toEqual([]);
    expect(asAnon.error?.code ?? 'empty').toMatch(new RegExp(`${PERMISSION_DENIED}|empty`));
    expect(asAnon.data ?? []).toEqual([]);
    for (const hidden of ['storage_path', 'calendar_block_id', 'blocked_until', 'instant_consent_id']) {
      const r = await clientClient.from('contracts').select(hidden).eq('id', contractId);
      expect(r.error?.code, hidden).toBe(PERMISSION_DENIED);
    }
  });

  it('el navegador no escribe contratos, firmas ni consentimientos, y no lee las firmas', async () => {
    const update = await hostClient.from('contracts').update({ status: 'paid' }).eq('id', contractId);
    const remove = await clientClient.from('contracts').delete().eq('id', contractId);
    const insert = await clientClient.from('contracts').insert({ quote_id: quoteId });
    const signatures = await clientClient.from('contract_signatures').select('contract_id').eq('contract_id', contractId);
    const signIt = await hostClient.from('contract_signatures').insert({ contract_id: contractId, party: 'host' });
    const consent = await hostClient.from('instant_book_consents').insert({ host_user_id: hostId, template_version: 'x', signed_name: 'Ana Pérez' });
    const readConsents = await hostClient.from('instant_book_consents').select('id, template_version').eq('host_user_id', hostId);
    for (const r of [update, remove, insert, signatures, signIt, consent]) expect(r.error?.code).toBe(PERMISSION_DENIED);
    expect(readConsents.error).toBeNull();
    const [row] = (await owner.query('select status from public.contracts where id = $1', [contractId])).rows;
    expect(row.status).toBe('awaiting_host');
  });

  it('un cambio de estado llega por Realtime al canal privado de la conversación', async () => {
    await clientClient.realtime.setAuth();
    const received: Record<string, unknown>[] = [];
    const channel = clientClient
      .channel(`conversation:${conversationId}`, { config: { private: true } })
      .on('broadcast', { event: 'contract' }, ({ payload }) => {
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
      await owner.query(`update public.contracts set status = 'expired', expired_at = now() where id = $1`, [contractId]);
      await expect.poll(() => received, { timeout: 10_000 }).toContainEqual({ id: contractId, quoteId, status: 'expired' });
    } finally {
      await clientClient.removeChannel(channel);
    }
  });
});

describe('el Cliente firma y paga (8b)', () => {
  // Each test makes several calls to the Stripe sandbox inside its transaction.
  const STRIPE_TIMEOUT = 120_000;
  const CARD = 'Carla Gómez';
  const pay = (tx: Tx, viewer: { id: string; email: undefined }, id: string, over: { name?: string; agree?: boolean } = {}, now = new Date()) =>
    startClientPayment(viewer, id, { name: over.name ?? CARD, agree: over.agree ?? true, ip: IP, userAgent: 'vitest' }, tx, now);

  /** A contract the Host already signed, with its PDF: the Client's turn. */
  async function clientTurn(tx: Tx, over: Partial<SendQuoteInput> = {}): Promise<string> {
    const id = await accepted(tx, over);
    await tx.execute(sql`update public.contracts set storage_path = ${`${id}/v1.pdf`}, sha256 = ${'b'.repeat(64)}, pdf_generated_at = now() where id = ${id}`);
    await verifiedCheck(tx);
    const signed = await signContractAsHost(host(), id, { name: 'Ana Pérez', ip: IP, userAgent: 'vitest' }, tx);
    if (!signed.ok) throw new Error(`signContractAsHost: ${signed.error}`);
    return id;
  }

  /** Signed and with its PaymentIntent: returns the contract and the PaymentIntent ids. */
  async function started(tx: Tx, over: Partial<SendQuoteInput> = {}): Promise<{ id: string; intentId: string }> {
    const id = await clientTurn(tx, over);
    const r = await pay(tx, client(), id);
    if (!r.ok) throw new Error(`startClientPayment: ${r.error}`);
    const intentId = r.clientSecret.split('_secret_')[0]!;
    intents.push(intentId);
    return { id, intentId };
  }

  /** The webhook, as the dispatcher hands it over (the same PaymentIntent Stripe returns). */
  const event = (type: string, intent: Stripe.PaymentIntent): IncomingStripeEvent => ({
    id: `evt_rls_${intent.id}`,
    type,
    source: 'platform',
    stripeAccountId: null,
    payload: { type, data: { object: intent } },
  });

  const paymentRow = async (tx: Tx, contractId: string) => (await rows(tx, sql`select * from public.payments where contract_id = ${contractId}`))[0];

  it('registra su firma, el pago con los montos de la cotización y un solo PaymentIntent', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      const id = await clientTurn(tx);
      const byHost = await pay(tx, host(), id);
      await tx.execute(sql`update public.host_stripe_accounts set transfers_status = 'pending' where user_id = ${hostId}`);
      const hostNotReady = await pay(tx, client(), id);
      const viewNotReady = await getContractView(client(), id, new Date(), tx);
      await tx.execute(sql`update public.host_stripe_accounts set transfers_status = 'active' where user_id = ${hostId}`);
      const oneWord = await pay(tx, client(), id, { name: 'Carla' });
      const noAgree = await pay(tx, client(), id, { agree: false });
      const notVerified = await pay(tx, client(), id);
      const viewUnverified = await getContractView(client(), id, new Date(), tx);
      const check = await verifiedCheck(tx, clientId);
      const view = await getContractView(client(), id, new Date(), tx);
      const ok = await pay(tx, client(), id);
      if (ok.ok) intents.push(ok.clientSecret.split('_secret_')[0]!);
      // A closed tab or a second click: the same PaymentIntent, and no second signature.
      const again = await pay(tx, client(), id, { name: '' });
      const c = await contractRow(tx, id);
      const signatures = await rows(tx, sql`select party, signed_name, identity_verification_id, pdf_sha256 from public.contract_signatures where contract_id = ${id} order by party`);
      const [q] = await rows(tx, sql`select client_total_cents, price_cents, client_fee_cents, platform_fee_cents, host_net_cents from public.quotes where id = ${c.quote_id as string}`);
      return { id, byHost, hostNotReady, viewNotReady, oneWord, noAgree, notVerified, viewUnverified, check, view, ok, again, c, signatures, q, payment: await paymentRow(tx, id) };
    });
    expect(result).toMatchObject({
      byHost: { ok: false, error: 'notFound' },
      hostNotReady: { ok: false, error: 'hostNotReady' },
      viewNotReady: { canPay: false, hostPayoutsReady: false },
      oneWord: { ok: false, error: 'fullName' },
      noAgree: { ok: false, error: 'agree' },
      notVerified: { ok: false, error: 'notVerified' },
      viewUnverified: { canPay: false, needsIdentity: true, clientMustSign: true },
      view: { canPay: true, needsIdentity: false, clientMustSign: true, payment: null },
      ok: { ok: true, clientSecret: expect.stringMatching(/^pi_.+_secret_/), amountCents: result.q!.client_total_cents },
      c: { status: 'awaiting_payment', client_signed_at: expect.anything(), paid_at: null },
    });
    expect(result.again).toEqual(result.ok);
    expect(result.signatures).toEqual([
      { party: 'client', signed_name: CARD, identity_verification_id: result.check, pdf_sha256: 'b'.repeat(64) },
      { party: 'host', signed_name: 'Ana Pérez', identity_verification_id: expect.any(String), pdf_sha256: 'b'.repeat(64) },
    ]);
    const p = result.payment!;
    expect(p).toMatchObject({
      quote_id: result.c.quote_id,
      client_user_id: clientId,
      host_user_id: hostId,
      amount_cents: result.q!.client_total_cents,
      price_cents: result.q!.price_cents,
      client_fee_cents: result.q!.client_fee_cents,
      platform_fee_cents: result.q!.platform_fee_cents,
      host_net_cents: result.q!.host_net_cents,
      currency: 'usd',
      transfer_group: `contract_${result.id}`,
      status: 'pending',
      stripe_customer_id: expect.stringMatching(/^cus_/),
    });
    // What Stripe received: the amount frozen in the quote, the card only, saved for later charges.
    const pi = await stripe.paymentIntents.retrieve(p.stripe_payment_intent_id as string);
    expect(pi).toMatchObject({
      amount: result.q!.client_total_cents,
      currency: 'usd',
      customer: p.stripe_customer_id,
      setup_future_usage: 'on_session',
      transfer_group: `contract_${result.id}`,
      metadata: { contract_id: result.id, payment_id: p.id, quote_id: result.c.quote_id },
      application_fee_amount: null,
    });
    // Captured when confirmed (Stripe's default, automatic_async): never capture_method manual.
    expect(pi.capture_method).not.toBe('manual');
    expect(pi.payment_method_types).toEqual(['card']);
  }, STRIPE_TIMEOUT);

  it('el navegador no lee la tabla de pagos', async () => {
    for (const reader of [clientClient, hostClient, anonClient()]) {
      const { error } = await reader.from('payments').select('id').limit(1);
      expect(error?.code).toBe(PERMISSION_DENIED);
    }
  });

  it('el webhook marca el pago: contrato pagado, cotización Convertida y aviso con email a los dos; repetido no cambia nada', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      await verifiedCheck(tx, clientId);
      const { id, intentId } = await started(tx);
      const confirmed = await stripe.paymentIntents.confirm(intentId, { payment_method: 'pm_card_visa' });
      // The browser's confirmation changes nothing: only the webhook does.
      const before = await contractRow(tx, id);
      await handlePaymentIntentEvent(event('payment_intent.succeeded', confirmed), tx);
      await handlePaymentIntentEvent(event('payment_intent.succeeded', confirmed), tx);
      // A late, out-of-order event doesn't move it back.
      await handlePaymentIntentEvent(event('payment_intent.processing', { ...confirmed, status: 'processing' }), tx);
      const c = await contractRow(tx, id);
      return {
        confirmed: confirmed.status,
        before: before.status,
        c,
        quote: await quoteStatus(tx, c.quote_id as string),
        payment: await paymentRow(tx, id),
        paidAgain: await pay(tx, client(), id),
        view: await getContractView(client(), id, new Date(), tx),
        clientNotes: await noticesOf(tx, clientId, 'contract-paid'),
        hostNotes: await noticesOf(tx, hostId, 'contract-paid-host'),
      };
    });
    expect(result).toMatchObject({
      confirmed: 'succeeded',
      before: 'awaiting_payment',
      c: { status: 'paid', paid_at: expect.anything() },
      quote: 'converted',
      payment: { status: 'succeeded', succeeded_at: expect.anything(), stripe_charge_id: expect.stringMatching(/^(ch|py)_/), stripe_payment_method_id: expect.stringMatching(/^pm_/) },
      paidAgain: { ok: false, error: 'paid' },
      view: { status: 'paid', canPay: false, payment: { status: 'succeeded' } },
    });
    const link = `/contracts/${result.c.id as string}`;
    expect(result.clientNotes).toEqual([{ kind: 'contract-paid', link, params: { title: 'Rodaje de un comercial' }, emails: 1 }]);
    expect(result.hostNotes).toEqual([{ kind: 'contract-paid-host', link, params: { title: 'Rodaje de un comercial' }, emails: 1 }]);
  }, STRIPE_TIMEOUT);

  it('una tarjeta rechazada deja el pago pendiente con su código, y el Cliente puede reintentar', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      await verifiedCheck(tx, clientId);
      const { id, intentId } = await started(tx);
      const declined = await stripe.paymentIntents.confirm(intentId, { payment_method: 'pm_card_chargeDeclined' }).then(
        () => null,
        (err: { code?: string }) => err.code,
      );
      const intent = await stripe.paymentIntents.retrieve(intentId);
      await handlePaymentIntentEvent(event('payment_intent.payment_failed', intent), tx);
      return {
        declined,
        c: await contractRow(tx, id),
        payment: await paymentRow(tx, id),
        view: await getContractView(client(), id, new Date(), tx),
        retry: await pay(tx, client(), id, { name: '' }),
      };
    });
    expect(result).toMatchObject({
      declined: 'card_declined',
      c: { status: 'awaiting_payment' },
      payment: { status: 'pending', last_error_code: 'generic_decline' },
      view: { canPay: true, clientMustSign: false, payment: { status: 'pending', lastErrorCode: 'generic_decline' } },
      retry: { ok: true },
    });
  }, STRIPE_TIMEOUT);

  it('a las 24 h pregunta a Stripe: sin pagar cancela el PaymentIntent y vence; cobrado, lo marca pagado', async () => {
    const result = await rolledBack(async (tx) => {
      await ready(tx);
      await verifiedCheck(tx, clientId);
      const unpaid = await started(tx);
      const charged = await started(tx, { start: at(6) });
      await stripe.paymentIntents.confirm(charged.intentId, { payment_method: 'pm_card_visa' });
      await tx.execute(sql`update public.contracts set host_sign_due_at = now() - interval '2 minutes', expires_at = now() - interval '1 minute' where id in (${unpaid.id}, ${charged.id})`);
      // The contract expiry leaves a payment in progress to this job.
      await expireContracts(new Date(), tx);
      const afterExpire = (await contractRow(tx, unpaid.id)).status;
      const settled = await settleDuePayments(new Date(), tx);
      const u = await contractRow(tx, unpaid.id);
      return {
        afterExpire,
        settled,
        unpaid: { c: u, quote: await quoteStatus(tx, u.quote_id as string), payment: await paymentRow(tx, unpaid.id) },
        charged: { c: await contractRow(tx, charged.id), payment: await paymentRow(tx, charged.id) },
        block: (await rows(tx, sql`select count(*)::int as n from public.listing_calendar_blocks where id = ${u.calendar_block_id as string}`))[0]!.n,
        intent: (await stripe.paymentIntents.retrieve(unpaid.intentId)).status,
        notes: await noticesOf(tx, clientId, 'contract-expired'),
      };
    });
    expect(result).toMatchObject({
      afterExpire: 'awaiting_payment',
      settled: 2,
      unpaid: { c: { status: 'expired' }, quote: 'expired', payment: { status: 'canceled', canceled_at: expect.anything() } },
      charged: { c: { status: 'paid' }, payment: { status: 'succeeded' } },
      block: 0,
      intent: 'canceled',
    });
    expect(result.notes).toEqual([expect.objectContaining({ params: { title: 'Rodaje de un comercial', missing: 'client' }, emails: 1 })]);
  }, STRIPE_TIMEOUT);
});
