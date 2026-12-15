'use server';

import { z } from 'zod';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { markConversationRead, sendMessage, type ChatMessage } from '@/lib/server/chat';
import { MAX_MESSAGE_LENGTH } from '@/lib/domain/chat';

// Chat (N6 part 2a): the only way a message gets into the database. The filter, the limit and
// the notices run in lib/server/chat.ts inside one transaction. Errors are keys of messages →
// Chat.errors.
export type SendChatResult = { ok: true; message: ChatMessage; messageCount: number } | { ok: false; error: string };

const Send = z.object({
  conversationId: z.uuid(),
  // The real limit is checked trimmed in lib/domain/chat.ts; this only stops huge payloads.
  body: z.string().max(MAX_MESSAGE_LENGTH * 2),
});

export async function sendChatMessage(input: { conversationId: string; body: string }): Promise<SendChatResult> {
  const viewer = await requireOnboardedUser(); // 1. authentication (email verified, onboarding done)
  const parsed = Send.safeParse(input); // 2. validation
  if (!parsed.success) return { ok: false, error: 'invalid' };
  try {
    // 3. authorization (one of the two people) and the rules, with the conversation locked
    return await sendMessage(viewer, parsed.data.conversationId, parsed.data.body);
  } catch {
    console.error('[chat] could not send a message');
    return { ok: false, error: 'generic' };
  }
}

const Read = z.object({ conversationId: z.uuid(), side: z.enum(['client', 'host']) });

/** The viewer read the conversation (on opening it, and on each message that arrives while open). */
export async function markChatRead(input: { conversationId: string; side: 'client' | 'host' }): Promise<void> {
  const viewer = await requireOnboardedUser();
  const parsed = Read.safeParse(input);
  if (!parsed.success) return;
  try {
    await markConversationRead(viewer, parsed.data.conversationId, parsed.data.side);
  } catch {
    console.error('[chat] could not mark a conversation as read');
  }
}
