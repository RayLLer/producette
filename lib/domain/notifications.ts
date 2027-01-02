/**
 * Notifications center (alcance 176-178; docs/notificaciones.md). A notification stores its
 * kind and parameters, never a finished text: the text comes from messages/*.json
 * (Notifications.kinds.<kind>) in the language of whoever reads it. Each stage registers
 * its kinds here (request received, quote sent, payment confirmed, …).
 */
export const NOTIFICATION_KINDS = [
  /** Infrastructure check (npm run notify:test, outside production). */
  'test',
  /** N2: Stripe Identity verified the person (web + email). */
  'identity-verified',
  /** N2: Stripe Identity needs a new attempt (web + email: the person has to act). */
  'identity-needs-input',
  /** N2: the Host's Stripe account can receive transfers (web + email). */
  'host-payouts-ready',
  /** N2: Stripe needs more data from the Host to keep paying out (web + email). */
  'host-payouts-action-needed',
  /** N3: the panel approved a listing; it is published (web + email). */
  'listing-approved',
  /** N3: the panel rejected a listing, with the reason (web + email: the Host has to act). */
  'listing-rejected',
  /** N3: the Host became a founder (8% for life) on their first approval (web + email). */
  'host-founder',
  /** N3 4b: the panel approved the changes of a published listing (web + email). */
  'listing-changes-approved',
  /** N3 4b: the panel sent the changes back, with the reason (web + email). */
  'listing-changes-rejected',
  /** N5 3c: the panel paused a reported listing, with the reason (web + email: the Host has to act). */
  'listing-paused-by-panel',
  /** N5 3c: the panel approved the review of a listing it had paused; it is published again (web + email). */
  'listing-reinstated',
  /** N5 3c: the panel handled a report (web only; never says whether it paused or dismissed). */
  'listing-report-reviewed',
  /** N6: a Client sent a request to the Host (web + email: 24 h to respond). */
  'booking-request-received',
  /** N6: the Host declined the Client's request (web + email). */
  'booking-request-declined',
  /** N6: the Client withdrew a request (web only, to the Host). */
  'booking-request-withdrawn',
  /** N6: the Host didn't respond in 24 h; the request expired (web + email, to the Client). */
  'booking-request-expired',
  /** N6: the same expiry, told to the Host (web only: it lowers their response rate). */
  'booking-request-missed',
  /** N6 2a: a new message in the chat; only the first of an unread burst (web + email). */
  'chat-message',
  /** N7: the Host sent a quote to the Client (web + email: it has an expiry date). */
  'quote-received',
  /** N7: the Host withdrew a quote before the Client answered (web only, to the Client). */
  'quote-withdrawn',
  /** N7: a quote expired without an answer, told to the Client (web + email; decision of 2026-12-21). */
  'quote-expired',
  /** N7: the same expiry, told to the Host (web + email: they can send a new one). */
  'quote-expired-host',
  /** N7 7b: the Client accepted the Host's quote (web + email: the contract follows). */
  'quote-accepted',
  /** N7 7b: the Client rejected the quote, with the optional reason (web + email). */
  'quote-rejected',
  /** N7 7b: the Client sent a counter-offer (web + email: the Host has 24 h to answer). */
  'quote-countered',
  /** N7 7b: the Host accepted the Client's counter-offer (web + email: the contract follows). */
  'counter-accepted',
  /** N7 7b: the Host declined the counter-offer; that round ends (web + email). */
  'counter-declined',
  /** N7 7b: the Host didn't answer the counter-offer in time, told to the Client (web + email). */
  'counter-expired',
  /** N7 7b: the same expiry, told to the Host (web + email; decision of 2026-12-21). */
  'counter-expired-host',
  /** N7 7c: a Client booked with Reserva Inmediata; the quote is accepted (web + email: the contract follows). */
  'instant-booking',
  /** N8 8a: a request expired because a contract took its hours (web + email). */
  'booking-request-slot-taken',
  /** N8 8a: the Host signed the contract; the Client's turn to sign and pay (web + email). */
  'contract-signed-host',
  /** N8 8a: the contract expired unsigned or unpaid; told to the Client (web + email). */
  'contract-expired',
  /** N8 8a: the same expiry, told to the Host (web + email). */
  'contract-expired-host',
  /** N8 8b: the payment went through; the booking is confirmed (web + email to the Client). */
  'contract-paid',
  /** N8 8b: the same, told to the Host (web + email). */
  'contract-paid-host',
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export function isNotificationKind(value: unknown): value is NotificationKind {
  return typeof value === 'string' && (NOTIFICATION_KINDS as readonly string[]).includes(value);
}

const MAX_LINK = 300;

/**
 * Where a notification leads: an internal path WITHOUT locale (the interface adds it), so the
 * same notification works in Spanish and English. Anything else is rejected.
 */
export function notificationLink(link: string | null | undefined): string | null {
  if (!link || link.length > MAX_LINK) return null;
  if (!link.startsWith('/') || link.startsWith('//') || link.startsWith('/\\')) return null;
  const withoutLocale = link.replace(/^\/(es|en)(?=\/|$)/, '');
  return withoutLocale === '' ? '/' : withoutLocale;
}

/** Text of the bell badge: hidden at 0, "9+" from 10. */
export function unreadBadge(count: number): string | null {
  if (count <= 0) return null;
  return count > 9 ? '9+' : String(count);
}
