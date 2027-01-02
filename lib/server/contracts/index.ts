import 'server-only';
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, gt, inArray, isNull, lt, lte, ne, or } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import {
  accounts,
  bookingRequests,
  contracts,
  contractSignatures,
  hostStripeAccounts,
  identityVerifications,
  instantBookConsents,
  listingCalendarBlocks,
  listings,
  listingZones,
  payments,
  productionTypes,
  profiles,
  quoteLines,
  quotes,
} from '@/lib/server/db/generated/schema';
import type { Viewer } from '@/lib/server/auth';
import { blockBooking } from '@/lib/server/calendar';
import { notify } from '@/lib/server/notifications';
import { deadlineScale } from '@/lib/server/deadline-scale';
import { supabaseAdmin } from '@/lib/server/supabase-admin';
import { JOB_BATCH_SIZE, type Job } from '@/lib/server/jobs/types';
import { renderContract, type ContractData } from './render';
import {
  cleanSignatureName,
  contractLanguage,
  contractDueAt,
  contractTransition,
  signatureNameError,
  type ContractLanguage,
  type ContractStatus,
  type SignatureNameError,
} from '@/lib/domain/contracts';
import { CONTRACT_TEMPLATE_VERSION } from '@/lib/domain/contract-template';
import { contractDeadlines } from '@/lib/domain/deadlines';
import { lineAmount, type LineKind } from '@/lib/domain/quotes';
import { publicHostName } from '@/lib/domain/account-display';

// Contracts (N8 part 8a; rules in lib/domain/contracts.ts; docs/contratos.md). Only the server
// writes contracts and signatures. A contract is created inside the transaction that accepts a
// quote (createContract): that is where the hours get blocked. Its PDF is rendered right after
// the commit (generateContractPdf), stored immutable in the private bucket contracts with its
// SHA-256, and sweep retries any that is still missing.

type Conn = Tx | typeof db;
type Side = 'client' | 'host';
type QuoteRow = typeof quotes.$inferSelect;
export type ContractRow = typeof contracts.$inferSelect;

const BUCKET = 'contracts';
/** Signed URLs of a contract PDF last 2 minutes (CLAUDE.md: short signed URLs). */
const SIGNED_URL_SECONDS = 120;
/** PDFs rendered per sweep run: each one takes a moment of CPU and an upload. */
const PDF_BATCH = 5;

const titleOf = (r: { primaryLocale: string; titleEs: string | null; titleEn: string | null }) =>
  (r.primaryLocale === 'en' ? r.titleEn : r.titleEs) ?? r.titleEs ?? r.titleEn ?? '';

/** Past its deadline but not yet marked by sweep: shown as expired already. */
function shownStatus(c: Pick<ContractRow, 'status' | 'hostSignDueAt' | 'expiresAt'>, now: Date): ContractStatus {
  const status = c.status as ContractStatus;
  const due = contractDueAt({ status, hostSignDueAt: new Date(c.hostSignDueAt), expiresAt: new Date(c.expiresAt) });
  return due && due.getTime() <= now.getTime() ? 'expired' : status;
}

const conversationPath = (side: Side, id: string) => (side === 'client' ? `/account/messages/${id}` : `/host/messages/${id}`);
export const contractPath = (id: string) => `/contracts/${id}`;
export const contractPdfPath = (id: string) => `${id}/v1.pdf`;

// ── Generation ───────────────────────────────────────────────────────────────

export type CreateContractError = 'notFree';

/**
 * Inside the transaction that accepts `q` (a quote, a counter-offer or a Reserva Inmediata):
 * blocks the hours plus the listing's buffer, creates the contract with its deadlines, and lets
 * the open requests over those hours expire ("slot_taken", alcance 90). Call it before any other
 * write: if the hours are taken (or no longer within the weekly hours) it writes nothing and the
 * caller answers "not free".
 *
 * With `instant`, the Host's advance consent for the current template (if they gave it) goes on
 * the contract; their signature is recorded when the PDF exists (generateContractPdf).
 */
export async function createContract(
  tx: Tx,
  q: QuoteRow,
  now: Date,
  opts: { instant?: boolean } = {},
): Promise<{ ok: true; id: string; instantConsent: boolean } | { ok: false; error: CreateContractError }> {
  const start = new Date(q.startsAt);
  const end = new Date(q.endsAt);
  const block = await blockBooking(tx, q.listingId, { start, end });
  if (!block.ok) return { ok: false, error: 'notFree' };

  const [listing] = await tx.select({ bufferMinutes: listings.bufferMinutes }).from(listings).where(eq(listings.id, q.listingId));
  const people = await tx
    .select({ id: accounts.id, locale: accounts.preferredLocale })
    .from(accounts)
    .where(inArray(accounts.id, [q.clientUserId, q.hostUserId]));
  const localeOf = (id: string) => (people.find((p) => p.id === id)?.locale === 'en' ? 'en' : 'es');
  // The advance signature needs the consent to the current template and, like any signature, a
  // verified identity check; without both the Host signs this one by hand within their 12 h.
  const [found] = opts.instant
    ? await tx
        .select({ id: instantBookConsents.id })
        .from(instantBookConsents)
        .where(and(eq(instantBookConsents.hostUserId, q.hostUserId), eq(instantBookConsents.templateVersion, CONTRACT_TEMPLATE_VERSION)))
    : [];
  const consent = found && (await verifiedIdentity(tx, q.hostUserId)) ? found : undefined;
  const deadlines = contractDeadlines(now, start, deadlineScale);

  const [row] = await tx
    .insert(contracts)
    .values({
      quoteId: q.id,
      conversationId: q.conversationId,
      listingId: q.listingId,
      clientUserId: q.clientUserId,
      hostUserId: q.hostUserId,
      startsAt: q.startsAt,
      endsAt: q.endsAt,
      bufferMinutes: listing?.bufferMinutes ?? 0,
      blockedUntil: block.blockedUntil.toISOString(),
      calendarBlockId: block.id,
      language: contractLanguage(localeOf(q.clientUserId), localeOf(q.hostUserId)),
      templateVersion: CONTRACT_TEMPLATE_VERSION,
      instantConsentId: consent?.id ?? null,
      hostSignDueAt: deadlines.hostSignDueAt.toISOString(),
      expiresAt: deadlines.expiresAt.toISOString(),
      createdAt: now.toISOString(),
    })
    .returning({ id: contracts.id });
  if (!row) throw new Error('contract_not_created');

  await expireOverlappingRequests(tx, q, block.blockedUntil, now);
  return { ok: true, id: row.id, instantConsent: Boolean(consent) };
}

/** Open requests of the listing over the blocked hours expire with "slot_taken"; their Clients get a notice. */
async function expireOverlappingRequests(tx: Tx, q: QuoteRow, blockedUntil: Date, now: Date) {
  const at = now.toISOString();
  const expired = await tx
    .update(bookingRequests)
    .set({ status: 'expired', expiredReason: 'slot_taken', closedAt: at })
    .where(
      and(
        eq(bookingRequests.listingId, q.listingId),
        eq(bookingRequests.status, 'open'),
        lt(bookingRequests.startsAt, blockedUntil.toISOString()),
        gt(bookingRequests.endsAt, q.startsAt),
      ),
    )
    .returning({ id: bookingRequests.id, clientUserId: bookingRequests.clientUserId });
  if (expired.length === 0) return;
  const [listing] = await tx
    .select({ primaryLocale: listings.primaryLocale, titleEs: listings.titleEs, titleEn: listings.titleEn })
    .from(listings)
    .where(eq(listings.id, q.listingId));
  for (const r of expired) {
    await notify(tx, {
      userId: r.clientUserId,
      kind: 'booking-request-slot-taken',
      params: { title: listing ? titleOf(listing) : '' },
      link: '/account/requests',
      email: true,
    });
  }
}

/** What the PDF shows, read from the stored contract and quote (never from the browser). */
async function contractData(conn: Conn, c: ContractRow): Promise<ContractData> {
  const [row] = await conn
    .select({
      q: quotes,
      kind: listings.kind,
      primaryLocale: listings.primaryLocale,
      titleEs: listings.titleEs,
      titleEn: listings.titleEn,
      zoneEs: listingZones.nameEs,
      zoneEn: listingZones.nameEn,
      typeEs: productionTypes.nameEs,
      typeEn: productionTypes.nameEn,
    })
    .from(quotes)
    .innerJoin(listings, eq(listings.id, quotes.listingId))
    .leftJoin(listingZones, eq(listingZones.key, listings.zoneKey))
    .leftJoin(productionTypes, eq(productionTypes.key, quotes.productionTypeKey))
    .where(eq(quotes.id, c.quoteId));
  if (!row) throw new Error('contract_quote_missing');
  const lines = await conn.select().from(quoteLines).where(eq(quoteLines.quoteId, c.quoteId)).orderBy(asc(quoteLines.position));
  const names = await conn
    .select({ userId: profiles.userId, segment: profiles.segment, name: profiles.displayName })
    .from(profiles)
    .where(
      or(
        and(eq(profiles.userId, c.clientUserId), eq(profiles.segment, 'client')),
        and(eq(profiles.userId, c.hostUserId), eq(profiles.segment, 'host')),
      ),
    );
  const nameOf = (userId: string, segment: Side) => names.find((n) => n.userId === userId && n.segment === segment)?.name?.trim() || '—';
  const { q } = row;
  return {
    id: c.id,
    language: c.language as ContractLanguage,
    templateVersion: c.templateVersion,
    generatedAt: new Date(c.createdAt),
    clientName: nameOf(c.clientUserId, 'client'),
    hostName: nameOf(c.hostUserId, 'host'),
    listing: { title: titleOf(row), kind: row.kind as 'location' | 'service', area: row.zoneEs && row.zoneEn ? { es: row.zoneEs, en: row.zoneEn } : null },
    startsAt: new Date(c.startsAt),
    endsAt: new Date(c.endsAt),
    people: q.people,
    productionType: row.typeEs && row.typeEn ? { es: row.typeEs, en: row.typeEn } : null,
    title: q.title,
    lines: lines.map((l) => {
      const line = { kind: l.kind as LineKind, description: l.description, quantity: l.quantity, unitCents: l.unitCents };
      return { ...line, amountCents: lineAmount(line) };
    }),
    clause: q.clause,
    priceCents: q.priceCents,
    clientFeeCents: q.clientFeeCents,
    clientTotalCents: q.clientTotalCents,
  };
}

/** The newest verified identity check of a person, the "ID verificado con KYC" of a signature. */
export async function verifiedIdentity(conn: Conn, userId: string): Promise<string | null> {
  const [row] = await conn
    .select({ id: identityVerifications.id })
    .from(identityVerifications)
    .where(and(eq(identityVerifications.userId, userId), eq(identityVerifications.status, 'verified')))
    .orderBy(desc(identityVerifications.verifiedAt))
    .limit(1);
  return row?.id ?? null;
}

/**
 * Renders the contract's PDF, stores it (never overwritten) and saves its hash. Idempotent: a
 * contract that has its PDF is left alone; if the upload already happened (a retry), the stored
 * file is read back and hashed instead. With Reserva Inmediata, the Host's signature from their
 * advance consent is recorded here, on this exact document. Runs outside the transaction that
 * created the contract (after the commit).
 */
export async function generateContractPdf(contractId: string, now = new Date(), conn: Conn = db): Promise<'generated' | 'exists' | 'skipped'> {
  const [c] = await conn.select().from(contracts).where(eq(contracts.id, contractId));
  if (!c) return 'skipped';
  if (c.sha256) return 'exists';
  if (c.status === 'expired') return 'skipped';

  const storage = supabaseAdmin().storage.from(BUCKET);
  const path = contractPdfPath(c.id);
  let { buffer, sha256 } = await renderContract(await contractData(conn, c));
  const { error } = await storage.upload(path, buffer, { contentType: 'application/pdf', upsert: false });
  if (error) {
    // Already there from an earlier try: that file is the contract, never a second render.
    const { data, error: readError } = await storage.download(path);
    if (readError || !data) throw new Error('contract_upload_failed');
    buffer = Buffer.from(await data.arrayBuffer());
    sha256 = createHash('sha256').update(buffer).digest('hex');
  }

  await conn.transaction(async (tx) => {
    const [locked] = await tx.select().from(contracts).where(eq(contracts.id, c.id)).for('update');
    if (!locked || locked.sha256) return;
    const at = now.toISOString();
    await tx.update(contracts).set({ storagePath: path, sha256, pdfGeneratedAt: at }).where(eq(contracts.id, c.id));
    if (locked.instantConsentId && locked.status === 'awaiting_host') await signFromConsent(tx, { ...locked, sha256 }, now);
  });
  return 'generated';
}

/** Reserva Inmediata: the Host's signature from their advance consent (decision of 2026-12-28). */
async function signFromConsent(tx: Tx, c: ContractRow & { sha256: string }, now: Date) {
  const next = contractTransition(c.status as ContractStatus, 'hostSign', 'host');
  if (!next || !c.instantConsentId) return;
  const [consent] = await tx.select().from(instantBookConsents).where(eq(instantBookConsents.id, c.instantConsentId));
  const identity = await verifiedIdentity(tx, c.hostUserId);
  // Without a verified identity check the Host signs by hand, like any contract.
  if (!consent || !identity) return;
  const at = now.toISOString();
  await tx.insert(contractSignatures).values({
    contractId: c.id,
    party: 'host',
    userId: c.hostUserId,
    method: 'instant_consent',
    signedName: consent.signedName,
    signedAt: at,
    ip: consent.ip,
    userAgent: consent.userAgent,
    identityVerificationId: identity,
    pdfSha256: c.sha256,
    instantConsentId: consent.id,
  });
  await tx.update(contracts).set({ status: next, hostSignedAt: at }).where(eq(contracts.id, c.id));
  // The Client's turn: the same notice as when a Host signs by hand.
  const [q] = await tx.select({ title: quotes.title }).from(quotes).where(eq(quotes.id, c.quoteId));
  await notify(tx, { userId: c.clientUserId, kind: 'contract-signed-host', params: { title: q?.title ?? '' }, link: contractPath(c.id), email: true });
}

/** sweep: PDFs that are still missing (the render right after the commit failed or was cut short). */
export async function generatePendingContractPdfs(now = new Date()): Promise<number> {
  const pending = await db
    .select({ id: contracts.id })
    .from(contracts)
    .where(and(isNull(contracts.sha256), ne(contracts.status, 'expired')))
    .orderBy(asc(contracts.createdAt))
    .limit(PDF_BATCH);
  let generated = 0;
  for (const { id } of pending) {
    try {
      if ((await generateContractPdf(id, now)) === 'generated') generated++;
    } catch {
      // No personal data in the logs: the id is enough to find it.
      console.error(`[contracts] PDF not generated for ${id}`);
    }
  }
  return generated;
}

export const contractPdfsJob: Job = { name: 'contract-pdfs', run: () => generatePendingContractPdfs() };

// ── Host's signature ─────────────────────────────────────────────────────────

export type SignContractError = 'notFound' | 'notYourTurn' | 'notReady' | 'expired' | 'notVerified' | SignatureNameError;

/**
 * "Firmar y aceptar" of the Host (alcance 133): records the typed name, the date, the IP, the
 * identity check and the hash of the stored PDF, and the contract waits for the Client. The
 * Client gets a notice with email: their turn to sign and pay.
 */
export async function signContractAsHost(
  viewer: Viewer,
  id: string,
  input: { name: string; ip: string | null; userAgent: string | null },
  conn: Conn = db,
  now = new Date(),
): Promise<{ ok: true } | { ok: false; error: SignContractError }> {
  const nameError = signatureNameError(input.name);
  return conn.transaction(async (tx) => {
    const [c] = await tx.select().from(contracts).where(eq(contracts.id, id)).for('update');
    if (!c || c.hostUserId !== viewer.id) return { ok: false as const, error: 'notFound' as const };
    const next = contractTransition(c.status as ContractStatus, 'hostSign', 'host');
    if (!next) return { ok: false as const, error: (c.status === 'expired' ? 'expired' : 'notYourTurn') as SignContractError };
    // Past the Host's 12 h, even if sweep hasn't marked it yet.
    if (new Date(c.hostSignDueAt).getTime() <= now.getTime()) return { ok: false as const, error: 'expired' as const };
    if (!c.sha256) return { ok: false as const, error: 'notReady' as const };
    if (nameError) return { ok: false as const, error: nameError };
    const identity = await verifiedIdentity(tx, viewer.id);
    if (!identity) return { ok: false as const, error: 'notVerified' as const };

    const at = now.toISOString();
    await tx.insert(contractSignatures).values({
      contractId: c.id,
      party: 'host',
      userId: viewer.id,
      method: 'click',
      signedName: cleanSignatureName(input.name),
      signedAt: at,
      ip: input.ip,
      userAgent: input.userAgent?.slice(0, 500) ?? null,
      identityVerificationId: identity,
      pdfSha256: c.sha256,
    });
    await tx.update(contracts).set({ status: next, hostSignedAt: at }).where(eq(contracts.id, c.id));
    const [q] = await tx.select({ title: quotes.title }).from(quotes).where(eq(quotes.id, c.quoteId));
    await notify(tx, {
      userId: c.clientUserId,
      kind: 'contract-signed-host',
      params: { title: q?.title ?? '' },
      link: contractPath(c.id),
      email: true,
    });
    return { ok: true as const };
  });
}

// ── Expiry (sweep) ───────────────────────────────────────────────────────────

/**
 * Open contracts past their deadline expire (decisions of 2026-12-28): the Host's 12 h while it
 * waits for them, the 24 h while it waits for the Client's signature. One waiting for payment is
 * settled by lib/server/payments.ts (settleDuePayments), which asks Stripe first. One bounded
 * batch with FOR UPDATE SKIP LOCKED; the update repeats the condition, so one signed meanwhile
 * stays as it is.
 */
export async function expireContracts(now = new Date(), conn: Conn = db): Promise<number> {
  return conn.transaction(async (tx) => {
    const at = now.toISOString();
    const dueCondition = or(
      and(eq(contracts.status, 'awaiting_host'), lte(contracts.hostSignDueAt, at)),
      and(inArray(contracts.status, ['awaiting_host', 'awaiting_client']), lte(contracts.expiresAt, at)),
    );
    const due = await tx
      .select()
      .from(contracts)
      .where(dueCondition)
      .orderBy(asc(contracts.expiresAt))
      .limit(JOB_BATCH_SIZE)
      .for('update', { skipLocked: true });

    let expired = 0;
    for (const c of due) {
      if (await expireContract(tx, c, now, dueCondition)) expired++;
    }
    return expired;
  });
}

/**
 * Expires one open contract, locked by the caller: frees the hours (the block goes; the contract
 * keeps its range for the record), the accepted quote ends as Vencida and both get a notice with
 * email saying who didn't do their part. `condition` is repeated in the update, so a contract
 * that changed meanwhile stays as it is. Returns whether it expired.
 */
export async function expireContract(tx: Tx, c: ContractRow, now: Date, condition?: ReturnType<typeof or>): Promise<boolean> {
  const at = now.toISOString();
  const [updated] = await tx
    .update(contracts)
    .set({ status: 'expired', expiredAt: at })
    .where(and(eq(contracts.id, c.id), inArray(contracts.status, ['awaiting_host', 'awaiting_client', 'awaiting_payment']), condition))
    .returning({ id: contracts.id });
  if (!updated) return false;
  if (c.calendarBlockId) await tx.delete(listingCalendarBlocks).where(eq(listingCalendarBlocks.id, c.calendarBlockId));
  const [q] = await tx
    .update(quotes)
    .set({ status: 'expired', closedAt: at })
    .where(and(eq(quotes.id, c.quoteId), eq(quotes.status, 'accepted')))
    .returning({ title: quotes.title });
  const title = q?.title ?? (await tx.select({ title: quotes.title }).from(quotes).where(eq(quotes.id, c.quoteId)))[0]?.title ?? '';
  // Who didn't do their part: the Host (signature) or the Client (signature and payment).
  const missing = c.status === 'awaiting_host' ? 'host' : 'client';
  await notify(tx, { userId: c.clientUserId, kind: 'contract-expired', params: { title, missing }, link: conversationPath('client', c.conversationId), email: true });
  await notify(tx, { userId: c.hostUserId, kind: 'contract-expired-host', params: { title, missing }, link: conversationPath('host', c.conversationId), email: true });
  return true;
}

export const expireContractsJob: Job = { name: 'expire-contracts', run: () => expireContracts() };

// ── Reading ──────────────────────────────────────────────────────────────────

/** A contract as the quote card in the chat shows it. */
export interface ContractBadge {
  id: string;
  status: ContractStatus;
  hostSignDueAt: string;
  expiresAt: string;
  /** Its PDF exists: it can be read and signed. */
  ready: boolean;
}

/** The contracts of some quotes, for one of their two parties. */
export async function contractsOfQuotes(viewer: Viewer, quoteIds: string[], conn: Conn = db, now = new Date()): Promise<Map<string, ContractBadge>> {
  if (quoteIds.length === 0) return new Map();
  const rows = await conn
    .select()
    .from(contracts)
    .where(and(inArray(contracts.quoteId, quoteIds), or(eq(contracts.clientUserId, viewer.id), eq(contracts.hostUserId, viewer.id))));
  return new Map(
    rows.map((c) => [
      c.quoteId,
      {
        id: c.id,
        status: shownStatus(c, now),
        hostSignDueAt: new Date(c.hostSignDueAt).toISOString(),
        expiresAt: new Date(c.expiresAt).toISOString(),
        ready: Boolean(c.sha256),
      },
    ]),
  );
}

/** A contract as its page shows it to one party. The Client never gets the Host's commission or net. */
export interface ContractView {
  id: string;
  side: Side;
  status: ContractStatus;
  conversationId: string;
  listingId: string;
  listingTitle: string;
  title: string;
  otherName: string | null;
  startsAt: string;
  endsAt: string;
  language: ContractLanguage;
  templateVersion: string;
  sha256: string | null;
  hostSignDueAt: string;
  expiresAt: string;
  priceCents: number;
  clientFeeCents: number;
  clientTotalCents: number;
  host: { platformFeeCents: number; hostNetCents: number; platformBps: number } | null;
  signatures: { party: Side; name: string; signedAt: string; instant: boolean }[];
  /** The Host can sign it now. */
  canSign: boolean;
  /** It's the viewer's turn but they have no verified identity check yet (alcance 133: ID verified with KYC). */
  needsIdentity: boolean;
  /** The Client can sign and pay (or pay, if they already signed) now (8b). */
  canPay: boolean;
  /** The Client still has to sign: "Firmar y pagar" asks for their name. */
  clientMustSign: boolean;
  /** The Host can receive the transfer; without it the Client can't pay (alcance, 13 de diciembre). */
  hostPayoutsReady: boolean;
  /** The Client's payment, as the webhook left it (null for the Host, or before signing). */
  payment: { status: 'pending' | 'requires_action' | 'processing' | 'succeeded' | 'canceled'; lastErrorCode: string | null } | null;
}

export async function getContractView(viewer: Viewer, id: string, now = new Date(), conn: Conn = db): Promise<ContractView | null> {
  const [c] = await conn.select().from(contracts).where(eq(contracts.id, id));
  if (!c) return null;
  const side: Side | null = c.clientUserId === viewer.id ? 'client' : c.hostUserId === viewer.id ? 'host' : null;
  if (!side) return null;
  const [row] = await conn
    .select({ q: quotes, primaryLocale: listings.primaryLocale, titleEs: listings.titleEs, titleEn: listings.titleEn })
    .from(quotes)
    .innerJoin(listings, eq(listings.id, quotes.listingId))
    .where(eq(quotes.id, c.quoteId));
  if (!row) return null;
  const other = side === 'client' ? c.hostUserId : c.clientUserId;
  const [otherProfile] = await conn
    .select({ name: profiles.displayName })
    .from(profiles)
    .where(and(eq(profiles.userId, other), eq(profiles.segment, side === 'client' ? 'host' : 'client')));
  const signatures = await conn
    .select({ party: contractSignatures.party, name: contractSignatures.signedName, signedAt: contractSignatures.signedAt, method: contractSignatures.method })
    .from(contractSignatures)
    .where(eq(contractSignatures.contractId, c.id))
    .orderBy(asc(contractSignatures.signedAt));
  const status = shownStatus(c, now);
  const { q } = row;
  const hostTurn = side === 'host' && status === 'awaiting_host' && Boolean(c.sha256);
  // The Client starts paying only before the 24 h; a payment already in progress carries on.
  const clientTurn =
    side === 'client' && (status === 'awaiting_client' || status === 'awaiting_payment') && new Date(c.expiresAt).getTime() > now.getTime();
  const verified = hostTurn || clientTurn ? Boolean(await verifiedIdentity(conn, viewer.id)) : false;
  const [payout] = await conn.select({ transfers: hostStripeAccounts.transfersStatus }).from(hostStripeAccounts).where(eq(hostStripeAccounts.userId, c.hostUserId));
  const hostPayoutsReady = payout?.transfers === 'active';
  const [payment] =
    side === 'client' ? await conn.select({ status: payments.status, lastErrorCode: payments.lastErrorCode }).from(payments).where(eq(payments.contractId, c.id)) : [];
  const paying = payment?.status === 'processing' || payment?.status === 'succeeded';
  return {
    id: c.id,
    side,
    status,
    conversationId: c.conversationId,
    listingId: c.listingId,
    listingTitle: titleOf(row),
    title: q.title,
    otherName: publicHostName(otherProfile?.name),
    startsAt: new Date(c.startsAt).toISOString(),
    endsAt: new Date(c.endsAt).toISOString(),
    language: c.language as ContractLanguage,
    templateVersion: c.templateVersion,
    sha256: c.sha256,
    hostSignDueAt: new Date(c.hostSignDueAt).toISOString(),
    expiresAt: new Date(c.expiresAt).toISOString(),
    priceCents: q.priceCents,
    clientFeeCents: q.clientFeeCents,
    clientTotalCents: q.clientTotalCents,
    host: side === 'host' ? { platformFeeCents: q.platformFeeCents, hostNetCents: q.hostNetCents, platformBps: q.appliedPlatformBps } : null,
    signatures: signatures.map((s) => ({ party: s.party as Side, name: s.name, signedAt: new Date(s.signedAt).toISOString(), instant: s.method === 'instant_consent' })),
    canSign: hostTurn && verified,
    needsIdentity: (hostTurn || clientTurn) && !verified,
    canPay: clientTurn && verified && hostPayoutsReady && !paying && Boolean(c.sha256),
    clientMustSign: status === 'awaiting_client',
    hostPayoutsReady,
    payment: payment ? { status: payment.status as NonNullable<ContractView['payment']>['status'], lastErrorCode: payment.lastErrorCode } : null,
  };
}

/** A short signed URL to the PDF, if the viewer is one of the two parties and it exists. */
export async function contractPdfUrl(viewer: Viewer, id: string, conn: Conn = db): Promise<string | null> {
  const [c] = await conn
    .select({ storagePath: contracts.storagePath, clientUserId: contracts.clientUserId, hostUserId: contracts.hostUserId })
    .from(contracts)
    .where(eq(contracts.id, id));
  if (!c || !c.storagePath || (c.clientUserId !== viewer.id && c.hostUserId !== viewer.id)) return null;
  const { data, error } = await supabaseAdmin()
    .storage.from(BUCKET)
    .createSignedUrl(c.storagePath, SIGNED_URL_SECONDS, { download: `producette-${id.slice(0, 8)}.pdf` });
  if (error || !data) return null;
  return data.signedUrl;
}

// ── Reserva Inmediata consent ────────────────────────────────────────────────

/** The Host accepted the current template for Reserva Inmediata. */
export async function hasInstantConsent(hostId: string, conn: Conn = db): Promise<boolean> {
  const [row] = await conn
    .select({ id: instantBookConsents.id })
    .from(instantBookConsents)
    .where(and(eq(instantBookConsents.hostUserId, hostId), eq(instantBookConsents.templateVersion, CONTRACT_TEMPLATE_VERSION)));
  return Boolean(row);
}

/**
 * Records the Host's advance consent for the current template (when they turn Reserva Inmediata
 * on). Once per template version: a second call changes nothing.
 */
export async function recordInstantConsent(
  tx: Tx,
  hostId: string,
  input: { name: string; ip: string | null; userAgent: string | null },
  now = new Date(),
): Promise<{ ok: true } | { ok: false; error: SignatureNameError }> {
  const nameError = signatureNameError(input.name);
  if (nameError) return { ok: false, error: nameError };
  await tx
    .insert(instantBookConsents)
    .values({
      hostUserId: hostId,
      templateVersion: CONTRACT_TEMPLATE_VERSION,
      signedName: cleanSignatureName(input.name),
      acceptedAt: now.toISOString(),
      ip: input.ip,
      userAgent: input.userAgent?.slice(0, 500) ?? null,
    })
    .onConflictDoNothing({ target: [instantBookConsents.hostUserId, instantBookConsents.templateVersion] });
  return { ok: true };
}
