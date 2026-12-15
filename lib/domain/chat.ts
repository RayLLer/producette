/**
 * Chat before the contract (alcance 93-106; decisions of 2026-12-15 in alcance section 5;
 * docs/chat.md). Pure rules: the contact-data filter, the 20-message limit, the panel queue and
 * when a new message notifies. The server applies them inside the send transaction.
 */

/** What replaces each piece of contact data: the message still goes out (decision of 2026-12-15). */
export const CHAT_MASK = '•••';
export const MAX_MESSAGE_LENGTH = 2000;
/** Messages of both people together, until a quote (N7) starts a new count. */
export const MESSAGE_LIMIT = 20;
/** From this message on both see how many are left. */
export const MESSAGE_WARNING_AT = 18;
/** More than this many blocks in one conversation puts it in the panel queue. */
export const BLOCKS_ALERT_THRESHOLD = 3;
/**
 * The email of a new message waits this long; the bell is immediate. Why the delay: in a live
 * chat the recipient reads each message as it arrives, so every message would start a new unread
 * burst and send another email. Waiting lets the server drop the email if the conversation was
 * read in the meantime: the email only reaches someone who really didn't see the message
 * (decision of 2026-12-15).
 */
export const CHAT_EMAIL_DELAY_MINUTES = 10;

export const CONTACT_KINDS = ['phone', 'email', 'handle', 'app'] as const;
export type ContactKind = (typeof CONTACT_KINDS)[number];

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
// "@" at the start or after a space/punctuation (not inside a word), then the user name.
const HANDLE = /(^|[^\w@.])@[A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?/g;
const APP = /\b(?:whats\s?app|instagram|telegram)\b/gi;
// 7 or more digits, alone or joined by the usual phone separators (space, dash, dot, brackets).
const PHONE = /\+?\(?\d(?:[\s\-.()]{0,3}\d){6,}/g;
// An amount with dots as thousands ("$1.500.000", "1.500.000 COP") is a price, not a phone.
const CURRENCY_BEFORE = /(?:\$|\b(?:USD|COP|MXN|EUR)\s?)$/i;
const CURRENCY_AFTER = /^\s?(?:USD|COP|MXN|EUR|d[oó]lares|dollars|pesos)\b/i;

export interface FilterResult {
  /** The text to store and show: equal to the input when nothing was found. */
  text: string;
  masked: boolean;
  /** What was found, without repeats, in the order of CONTACT_KINDS. */
  kinds: ContactKind[];
}

/**
 * Hides only the obvious patterns (alcance 96-102): phones, emails, @users and the words
 * whatsapp, instagram and telegram. Prices like "$1,500" or "1500" pass.
 */
export function filterContactData(input: string): FilterResult {
  const found = new Set<ContactKind>();
  let text = input.replace(EMAIL, () => {
    found.add('email');
    return CHAT_MASK;
  });
  text = text.replace(HANDLE, (_match, before: string) => {
    found.add('handle');
    return `${before}${CHAT_MASK}`;
  });
  text = text.replace(APP, () => {
    found.add('app');
    return CHAT_MASK;
  });
  text = text.replace(PHONE, (match, offset: number, whole: string) => {
    const before = whole.slice(0, offset);
    const after = whole.slice(offset + match.length);
    if (CURRENCY_BEFORE.test(before) || CURRENCY_AFTER.test(after)) return match;
    found.add('phone');
    return CHAT_MASK;
  });
  const kinds = CONTACT_KINDS.filter((k) => found.has(k));
  return { text, masked: kinds.length > 0, kinds };
}

export type MessageBodyError = 'empty' | 'tooLong';

/** The text of a message, measured without the spaces at its edges. */
export function messageBodyError(body: string): MessageBodyError | null {
  const trimmed = body.trim();
  if (trimmed.length === 0) return 'empty';
  if (trimmed.length > MAX_MESSAGE_LENGTH) return 'tooLong';
  return null;
}

export type ChatLimitState = 'open' | 'warning' | 'paused';

/**
 * State of the conversation after `sent` messages since the count started: from the 18th both
 * see the warning; at 20 it pauses and the 21st is refused until a quote (decision of 2026-12-15).
 */
export function chatLimit(sent: number): { state: ChatLimitState; remaining: number } {
  const remaining = Math.max(0, MESSAGE_LIMIT - sent);
  if (remaining === 0) return { state: 'paused', remaining };
  return { state: sent >= MESSAGE_WARNING_AT ? 'warning' : 'open', remaining };
}

/** In the panel queue: more than 3 blocks, and some of them not reviewed yet. */
export function needsPanelReview(input: { blocks: number; reviewedBlocks: number }): boolean {
  return input.blocks > BLOCKS_ALERT_THRESHOLD && input.blocks > input.reviewedBlocks;
}

/**
 * Bell and email only for the first message of an unread burst: if the recipient already had
 * unread messages from this person, the earlier notice still stands (decision of 2026-12-15).
 */
export function notifiesRecipient(unreadBefore: number): boolean {
  return unreadBefore === 0;
}
