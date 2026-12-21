'use server';

import { z } from 'zod';
import { requireOnboardedUser } from '@/lib/server/onboarding';
import { markConversationRead, sendMessage, type ChatMessage } from '@/lib/server/chat';
import { createChatPhotoUpload, processChatPhotoUpload } from '@/lib/server/chat-photos';
import { MAX_CHAT_PHOTOS, MAX_CHAT_PHOTO_BYTES, MAX_MESSAGE_LENGTH } from '@/lib/domain/chat';

// Chat (N6 part 2a): the only way a message gets into the database. The filter, the limit and
// the notices run in lib/server/chat.ts inside one transaction. Errors are keys of messages →
// Chat.errors.
export type SendChatResult = { ok: true; message: ChatMessage; messageCount: number } | { ok: false; error: string };

const Send = z.object({
  conversationId: z.uuid(),
  // The real limit is checked trimmed in lib/domain/chat.ts; this only stops huge payloads.
  body: z.string().max(MAX_MESSAGE_LENGTH * 2),
  // Photos already processed by processChatPhoto; the server checks they are the sender's.
  photoIds: z.array(z.uuid()).max(MAX_CHAT_PHOTOS).default([]),
});

export async function sendChatMessage(input: { conversationId: string; body: string; photoIds?: string[] }): Promise<SendChatResult> {
  const viewer = await requireOnboardedUser(); // 1. authentication (email verified, onboarding done)
  const parsed = Send.safeParse(input); // 2. validation
  if (!parsed.success) return { ok: false, error: 'invalid' };
  try {
    // 3. authorization (one of the two people) and the rules, with the conversation locked
    return await sendMessage(viewer, parsed.data.conversationId, parsed.data.body, undefined, undefined, parsed.data.photoIds);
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

// Photos (N6 2b): the browser asks for a signed URL, uploads the original to photo-uploads and
// asks the server to process it, one photo at a time. Errors are keys of Chat.errors.
export type ChatPhotoUploadResult = { ok: true; path: string; token: string } | { ok: false; error: string };

const PhotoUpload = z.object({
  conversationId: z.uuid(),
  contentType: z.string().max(100),
  size: z.number().int().positive().max(MAX_CHAT_PHOTO_BYTES),
});

export async function createChatPhotoUploadAction(input: { conversationId: string; contentType: string; size: number }): Promise<ChatPhotoUploadResult> {
  const viewer = await requireOnboardedUser();
  const parsed = PhotoUpload.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'typeInvalid' };
  try {
    const { conversationId, ...file } = parsed.data;
    return await createChatPhotoUpload(viewer, conversationId, file);
  } catch {
    console.error('[chat] could not create a photo upload');
    return { ok: false, error: 'uploadFailed' };
  }
}

export type ChatPhotoProcessResult = { ok: true; id: string } | { ok: false; error: string };

const PhotoProcess = z.object({ conversationId: z.uuid(), path: z.string().max(200) });

export async function processChatPhotoAction(input: { conversationId: string; path: string }): Promise<ChatPhotoProcessResult> {
  const viewer = await requireOnboardedUser();
  const parsed = PhotoProcess.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'uploadFailed' };
  try {
    const result = await processChatPhotoUpload(viewer, parsed.data.conversationId, parsed.data.path);
    return result.ok ? { ok: true, id: result.id } : result;
  } catch {
    console.error('[chat] could not process a photo');
    return { ok: false, error: 'uploadFailed' };
  }
}
