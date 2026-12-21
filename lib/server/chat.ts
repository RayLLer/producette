import 'server-only';
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import { accounts, conversations, emailOutbox, listings, messageBlocks, messages, notifications, profiles } from '@/lib/server/db/generated/schema';
import { logAudit, type PanelViewer, type Viewer } from '@/lib/server/auth';
import { notify } from '@/lib/server/notifications';
import { markRequestsResponded } from '@/lib/server/booking-requests';
import { attachPhotos, lockUnsentPhotos } from '@/lib/server/chat-photos';
import { markCountersViewed, markQuotesViewed } from '@/lib/server/quotes';
import { initialsFor, publicHostName } from '@/lib/domain/account-display';
import {
  BLOCKS_ALERT_THRESHOLD,
  CHAT_EMAIL_DELAY_MINUTES,
  chatLimit,
  filterContactData,
  messageBodyError,
  needsPanelReview,
  notifiesRecipient,
  type ContactKind,
  type MessageBodyError,
} from '@/lib/domain/chat';

// Chat before the contract (N6 part 2a; rules in lib/domain/chat.ts; docs/chat.md). The browser
// never writes messages: it sends through a Server Action after requireUser(), and this module
// filters, counts and stores inside one transaction. New messages reach the other person by
// Realtime (the trigger of the chat migration broadcasts on the private channel conversation:<id>).

type Conn = Tx | typeof db;
export type ChatSide = 'client' | 'host';

/** Where each person reads a conversation (the menu of their mode). */
export function conversationPath(side: ChatSide, id: string): string {
  return side === 'client' ? `/account/messages/${id}` : `/host/messages/${id}`;
}

const sideOf = (c: { clientUserId: string; hostUserId: string }, userId: string): ChatSide | null =>
  c.clientUserId === userId ? 'client' : c.hostUserId === userId ? 'host' : null;

const other = (side: ChatSide): ChatSide => (side === 'client' ? 'host' : 'client');

async function displayName(conn: Conn, userId: string, segment: ChatSide): Promise<string | null> {
  const [row] = await conn
    .select({ name: profiles.displayName })
    .from(profiles)
    .where(and(eq(profiles.userId, userId), eq(profiles.segment, segment)));
  return row?.name ?? null;
}

export type ContactError = 'notFound' | 'own';

/**
 * "Contactar al Host" from a listing: opens (or finds) the pair's conversation. The listing has
 * to be public (published, Host verified and not anonymized) and not the viewer's own.
 */
export async function openConversationFromListing(
  viewer: Viewer,
  listingId: string,
  conn: Conn = db,
): Promise<{ ok: true; id: string } | { ok: false; error: ContactError }> {
  return conn.transaction(async (tx) => {
    const [row] = await tx
      .select({ hostUserId: listings.hostUserId, status: listings.status, verifiedAt: accounts.identityVerifiedAt, anonymizedAt: accounts.anonymizedAt })
      .from(listings)
      .innerJoin(accounts, eq(accounts.id, listings.hostUserId))
      .where(eq(listings.id, listingId));
    if (!row || row.status !== 'published' || !row.verifiedAt || row.anonymizedAt) return { ok: false as const, error: 'notFound' as const };
    if (row.hostUserId === viewer.id) return { ok: false as const, error: 'own' as const };
    const [conversation] = await tx
      .insert(conversations)
      .values({ clientUserId: viewer.id, hostUserId: row.hostUserId })
      // A no-op update so an existing conversation also returns its id (and keeps its activity).
      .onConflictDoUpdate({ target: [conversations.clientUserId, conversations.hostUserId], set: { clientUserId: sql`excluded.client_user_id` } })
      .returning({ id: conversations.id });
    return { ok: true as const, id: conversation!.id };
  });
}

export interface ChatMessage {
  id: string;
  senderUserId: string;
  /** May be empty when the message has photos. */
  body: string;
  masked: boolean;
  /** Photos of the message, in order (N6 2b); seen through /api/chat-photos/<id>. */
  photoIds: string[];
  /** A quote card (N7): the message has no text; the card comes from listQuoteCards. */
  quoteId: string | null;
  createdAt: string;
}

export type SendError = MessageBodyError | 'notFound' | 'paused' | 'unavailable' | 'photosInvalid';

/**
 * Sends a message, with up to 5 photos already processed (lib/server/chat-photos.ts): with
 * photos the text is optional and the whole message counts as one. Filters contact data (it goes out masked and the original is logged for the
 * panel), counts it toward the 20 (the 21st is refused until a quote), marks the open requests as
 * answered when the Host writes, and tells the other person only when nothing of this sender was
 * unread (bell + email per unread burst; decisions of 2026-12-15).
 */
export async function sendMessage(
  viewer: Viewer,
  conversationId: string,
  body: string,
  conn: Conn = db, // tests pass an outer transaction to roll everything back
  now = new Date(),
  photoIds: readonly string[] = [],
): Promise<{ ok: true; message: ChatMessage; messageCount: number } | { ok: false; error: SendError }> {
  const invalid = messageBodyError(body, photoIds.length);
  if (invalid) return { ok: false, error: invalid };
  const original = body.trim();

  return conn.transaction(async (tx) => {
    // Locked: two messages at once can't both be the 20th.
    const [c] = await tx.select().from(conversations).where(eq(conversations.id, conversationId)).for('update');
    const side = c ? sideOf(c, viewer.id) : null;
    if (!c || !side) return { ok: false as const, error: 'notFound' as const };
    const recipientId = side === 'client' ? c.hostUserId : c.clientUserId;
    const [recipient] = await tx.select({ anonymizedAt: accounts.anonymizedAt }).from(accounts).where(eq(accounts.id, recipientId));
    if (!recipient || recipient.anonymizedAt) return { ok: false as const, error: 'unavailable' as const };
    if (chatLimit(c.messageCount).state === 'paused') return { ok: false as const, error: 'paused' as const };
    // The photos are the sender's, of this conversation and not in a message yet (locked).
    if (!(await lockUnsentPhotos(tx, viewer, c.id, photoIds))) return { ok: false as const, error: 'photosInvalid' as const };

    const filtered = filterContactData(original);
    const recipientReadAt = side === 'client' ? c.hostLastReadAt : c.clientLastReadAt;
    const [unread] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, c.id),
          eq(messages.senderUserId, viewer.id),
          recipientReadAt ? sql`${messages.createdAt} > ${recipientReadAt}::timestamptz` : undefined,
        ),
      );

    // The count goes up before the insert: the broadcast trigger sends it with the message.
    // The caption is filtered; the photos can't be (no image recognition in Phase 1): the chat
    // warns that contact data in a photo breaks the rules (decision of 2026-12-15).
    const messageCount = c.messageCount + 1;
    await tx
      .update(conversations)
      .set({
        messageCount,
        lastActivityAt: sql`now()`,
        // Writing means the sender has read the conversation up to here.
        ...(side === 'client' ? { clientLastReadAt: sql`now()` } : { hostLastReadAt: sql`now()` }),
      })
      .where(eq(conversations.id, c.id));
    const [message] = await tx
      .insert(messages)
      .values({ conversationId: c.id, senderUserId: viewer.id, body: filtered.text, masked: filtered.masked, photoIds: [...photoIds] })
      .returning();
    if (!message) throw new Error('message_not_created');
    await attachPhotos(tx, message.id, photoIds);

    if (filtered.masked) {
      await tx.insert(messageBlocks).values({
        messageId: message.id,
        conversationId: c.id,
        senderUserId: viewer.id,
        originalBody: original,
        kinds: filtered.kinds,
      });
    }
    if (side === 'host') await markRequestsResponded(tx, c.id, now);

    if (notifiesRecipient(unread?.n ?? 0)) {
      const name = publicHostName(await displayName(tx, viewer.id, side));
      await notify(tx, {
        userId: recipientId,
        kind: 'chat-message',
        params: { name: name ?? 'none' },
        link: conversationPath(other(side), c.id),
        email: true,
        // The email waits; reading the conversation before it goes out drops it (see the constant).
        emailDelaySeconds: CHAT_EMAIL_DELAY_MINUTES * 60,
      });
    }
    return {
      ok: true as const,
      messageCount,
      message: {
        id: message.id,
        senderUserId: message.senderUserId,
        body: message.body,
        masked: message.masked,
        photoIds: message.photoIds,
        quoteId: null,
        createdAt: new Date(message.createdAt).toISOString(),
      },
    };
  });
}

/**
 * The viewer has read the conversation up to now: clears its unread count and the chat bell
 * notices that lead to it, and drops the chat emails still waiting to go out (they were delayed
 * CHAT_EMAIL_DELAY_MINUTES for this). Returns false when the viewer isn't on that side.
 */
export async function markConversationRead(viewer: Viewer, conversationId: string, side: ChatSide, conn: Conn = db): Promise<boolean> {
  return conn.transaction(async (tx) => {
    const mine = side === 'client' ? conversations.clientUserId : conversations.hostUserId;
    const updated = await tx
      .update(conversations)
      .set(side === 'client' ? { clientLastReadAt: sql`now()` } : { hostLastReadAt: sql`now()` })
      .where(and(eq(conversations.id, conversationId), eq(mine, viewer.id)))
      .returning({ id: conversations.id });
    if (updated.length === 0) return false;
    // The Client opened the conversation: the sent quotes become "Vista" for the Host (N7).
    if (side === 'client') await markQuotesViewed(tx, conversationId, viewer.id);
    // The Host opened it: the Client's counter-offers become "Vista" for the Client (N7 7b).
    else await markCountersViewed(tx, conversationId, viewer.id);
    const path = conversationPath(side, conversationId);
    // Only rows no sweep is sending right now (no live lease): those go out as they are.
    await tx
      .update(emailOutbox)
      .set({ status: 'skipped', skipReason: 'read_in_app' })
      .where(
        and(
          eq(emailOutbox.toUserId, viewer.id),
          eq(emailOutbox.status, 'pending'),
          sql`(${emailOutbox.leaseUntil} is null or ${emailOutbox.leaseUntil} < now())`,
          sql`${emailOutbox.dedupeKey} in (
            select 'notification/' || n.id from public.notifications n
            where n.user_id = ${viewer.id}::uuid and n.kind = 'chat-message' and n.link = ${path}
          )`,
        ),
      );
    await tx
      .update(notifications)
      .set({ readAt: sql`now()` })
      .where(
        and(
          eq(notifications.userId, viewer.id),
          eq(notifications.kind, 'chat-message'),
          eq(notifications.link, path),
          isNull(notifications.readAt),
        ),
      );
    return true;
  });
}

export interface ConversationSummary {
  id: string;
  otherName: string | null;
  otherInitials: string;
  lastBody: string | null;
  /** Photos of the last message (the preview says "Foto" when it has no text). */
  lastPhotos: number;
  /** The last message is a quote card (the preview says "Cotización"). */
  lastIsQuote: boolean;
  lastFromMe: boolean;
  lastActivityAt: Date;
  unread: number;
}

/** The inbox of one mode: the viewer's conversations on that side, the most recent first. */
export async function listConversations(viewer: Viewer, side: ChatSide): Promise<ConversationSummary[]> {
  const mine = side === 'client' ? conversations.clientUserId : conversations.hostUserId;
  const otherId = side === 'client' ? conversations.hostUserId : conversations.clientUserId;
  const readAt = side === 'client' ? sql`"conversations"."client_last_read_at"` : sql`"conversations"."host_last_read_at"`;
  const rows = await db
    .select({
      id: conversations.id,
      lastActivityAt: conversations.lastActivityAt,
      otherName: profiles.displayName,
      lastBody: sql<string | null>`(
        select m.body from public.messages m
        where m.conversation_id = "conversations"."id" order by m.created_at desc limit 1
      )`,
      lastPhotos: sql<number>`coalesce((
        select cardinality(m.photo_ids) from public.messages m
        where m.conversation_id = "conversations"."id" order by m.created_at desc limit 1
      ), 0)`,
      lastIsQuote: sql<boolean>`coalesce((
        select m.quote_id is not null from public.messages m
        where m.conversation_id = "conversations"."id" order by m.created_at desc limit 1
      ), false)`,
      lastSender: sql<string | null>`(
        select m.sender_user_id from public.messages m
        where m.conversation_id = "conversations"."id" order by m.created_at desc limit 1
      )`,
      unread: sql<number>`(
        select count(*)::int from public.messages m
        where m.conversation_id = "conversations"."id"
          and m.sender_user_id <> ${viewer.id}::uuid
          and m.created_at > coalesce(${readAt}, '-infinity'::timestamptz)
      )`,
    })
    .from(conversations)
    .leftJoin(profiles, and(eq(profiles.userId, otherId), eq(profiles.segment, other(side))))
    .where(eq(mine, viewer.id))
    .orderBy(desc(conversations.lastActivityAt))
    .limit(100);
  return rows.map((r) => ({
    id: r.id,
    otherName: publicHostName(r.otherName),
    otherInitials: initialsFor(r.otherName),
    lastBody: r.lastBody,
    lastPhotos: r.lastPhotos,
    lastIsQuote: r.lastIsQuote,
    lastFromMe: r.lastSender === viewer.id,
    lastActivityAt: new Date(r.lastActivityAt),
    unread: r.unread,
  }));
}

/** Conversations of one side with something unread (menu badge). */
export async function countUnreadConversations(viewer: Viewer, side: ChatSide): Promise<number> {
  const mine = side === 'client' ? conversations.clientUserId : conversations.hostUserId;
  const readAt = side === 'client' ? sql`"conversations"."client_last_read_at"` : sql`"conversations"."host_last_read_at"`;
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(conversations)
    .where(
      and(
        eq(mine, viewer.id),
        sql`exists (
          select 1 from public.messages m
          where m.conversation_id = "conversations"."id"
            and m.sender_user_id <> ${viewer.id}::uuid
            and m.created_at > coalesce(${readAt}, '-infinity'::timestamptz)
        )`,
      ),
    );
  return row?.n ?? 0;
}

export const MESSAGES_SHOWN = 200;

export interface ConversationView {
  id: string;
  side: ChatSide;
  other: { name: string | null; initials: string; identityVerified: boolean; available: boolean };
  /** The last messages, oldest first. */
  messages: ChatMessage[];
  messageCount: number;
}

/** One conversation for the viewer on the given side (null if it isn't theirs on that side). */
export async function getConversation(viewer: Viewer, id: string, side: ChatSide): Promise<ConversationView | null> {
  const [c] = await db.select().from(conversations).where(eq(conversations.id, id));
  if (!c || sideOf(c, viewer.id) !== side) return null;
  const otherId = side === 'client' ? c.hostUserId : c.clientUserId;
  const [person] = await db
    .select({ verifiedAt: accounts.identityVerifiedAt, anonymizedAt: accounts.anonymizedAt, name: profiles.displayName })
    .from(accounts)
    .leftJoin(profiles, and(eq(profiles.userId, accounts.id), eq(profiles.segment, other(side))))
    .where(eq(accounts.id, otherId));
  const latest = await db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, id))
    .orderBy(desc(messages.createdAt))
    .limit(MESSAGES_SHOWN);
  return {
    id,
    side,
    other: {
      name: person?.anonymizedAt ? null : publicHostName(person?.name),
      initials: initialsFor(person?.anonymizedAt ? null : person?.name),
      identityVerified: Boolean(person?.verifiedAt),
      available: Boolean(person) && !person?.anonymizedAt,
    },
    messages: latest.reverse().map((m) => ({
      id: m.id,
      senderUserId: m.senderUserId,
      body: m.body,
      masked: m.masked,
      photoIds: m.photoIds,
      quoteId: m.quoteId,
      createdAt: new Date(m.createdAt).toISOString(),
    })),
    messageCount: c.messageCount,
  };
}

// ── Panel: "Mensajes bloqueados" ─────────────────────────────────────────────

export interface BlockedQueueItem {
  conversationId: string;
  clientName: string | null;
  hostName: string | null;
  blocks: number;
  unreviewed: number;
  lastBlockAt: string;
}

const profileName = (column: 'client_user_id' | 'host_user_id', segment: ChatSide) =>
  sql<string | null>`(
    select p.display_name from public.profiles p
    where p.user_id = "conversations"."${sql.raw(column)}" and p.segment = ${segment}
  )`;

/**
 * Conversations with more than 3 blocks and some not reviewed yet (decision of 2026-12-15), the
 * oldest unreviewed block first. The caller checks the panel role.
 */
export async function listBlockedQueue(conn: Conn = db): Promise<BlockedQueueItem[]> {
  const rows = await conn
    .select({
      conversationId: messageBlocks.conversationId,
      blocks: sql<number>`count(*)::int`,
      unreviewed: sql<number>`(count(*) filter (where ${messageBlocks.reviewedAt} is null))::int`,
      firstUnreviewedAt: sql<string>`min(${messageBlocks.createdAt}) filter (where ${messageBlocks.reviewedAt} is null)`,
      lastBlockAt: sql<string>`max(${messageBlocks.createdAt})`,
      clientName: profileName('client_user_id', 'client'),
      hostName: profileName('host_user_id', 'host'),
    })
    .from(messageBlocks)
    .innerJoin(conversations, eq(conversations.id, messageBlocks.conversationId))
    .groupBy(messageBlocks.conversationId, conversations.id)
    .having(
      and(
        sql`count(*) > ${BLOCKS_ALERT_THRESHOLD}`,
        sql`count(*) filter (where ${messageBlocks.reviewedAt} is null) > 0`,
      ),
    )
    .orderBy(asc(sql`min(${messageBlocks.createdAt}) filter (where ${messageBlocks.reviewedAt} is null)`));
  return rows.map((r) => ({
    conversationId: r.conversationId,
    clientName: r.clientName,
    hostName: r.hostName,
    blocks: r.blocks,
    unreviewed: r.unreviewed,
    lastBlockAt: r.lastBlockAt,
  }));
}

/** How many conversations wait in the queue (panel home). */
export async function countBlockedQueue(): Promise<number> {
  return (await listBlockedQueue()).length;
}

export interface BlockedMessage {
  id: string;
  sender: ChatSide;
  originalBody: string;
  shownBody: string;
  kinds: ContactKind[];
  createdAt: string;
  reviewedAt: string | null;
}

/** The blocks of one conversation, newest first, for the panel. Only the blocked texts. */
export async function getBlockedConversation(conversationId: string, conn: Conn = db) {
  const [c] = await conn
    .select({
      id: conversations.id,
      clientUserId: conversations.clientUserId,
      hostUserId: conversations.hostUserId,
      clientName: profileName('client_user_id', 'client'),
      hostName: profileName('host_user_id', 'host'),
    })
    .from(conversations)
    .where(eq(conversations.id, conversationId));
  if (!c) return null;
  const rows = await conn
    .select({ b: messageBlocks, shownBody: messages.body })
    .from(messageBlocks)
    .innerJoin(messages, eq(messages.id, messageBlocks.messageId))
    .where(eq(messageBlocks.conversationId, conversationId))
    .orderBy(desc(messageBlocks.createdAt));
  const blocks: BlockedMessage[] = rows.map(({ b, shownBody }) => ({
    id: b.id,
    sender: b.senderUserId === c.clientUserId ? 'client' : 'host',
    originalBody: b.originalBody,
    shownBody,
    kinds: b.kinds as ContactKind[],
    createdAt: b.createdAt,
    reviewedAt: b.reviewedAt,
  }));
  const reviewed = blocks.filter((b) => b.reviewedAt !== null).length;
  return {
    id: c.id,
    clientName: c.clientName,
    hostName: c.hostName,
    blocks,
    canReview: needsPanelReview({ blocks: blocks.length, reviewedBlocks: reviewed }),
  };
}

export type ReviewBlocksError = 'notFound' | 'nothingToReview';

/** "Marcar revisada": every unreviewed block of the conversation, with the note in audit_log. */
export async function markBlocksReviewed(
  actor: PanelViewer,
  conversationId: string,
  note: string,
  conn: Conn = db, // tests pass an outer transaction (audit_log is insert-only)
): Promise<{ ok: true; reviewed: number } | { ok: false; error: ReviewBlocksError }> {
  return conn.transaction(async (tx) => {
    const [c] = await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.id, conversationId)).for('update');
    if (!c) return { ok: false as const, error: 'notFound' as const };
    const reviewed = await tx
      .update(messageBlocks)
      .set({ reviewedAt: sql`now()`, reviewedBy: actor.id })
      .where(and(eq(messageBlocks.conversationId, conversationId), isNull(messageBlocks.reviewedAt)))
      .returning({ id: messageBlocks.id });
    if (reviewed.length === 0) return { ok: false as const, error: 'nothingToReview' as const };
    await logAudit(tx, {
      actor,
      action: 'chat.blocks.review',
      entityType: 'conversation',
      entityId: conversationId,
      reason: note,
      data: { blockIds: reviewed.map((r) => r.id) },
    });
    return { ok: true as const, reviewed: reviewed.length };
  });
}
