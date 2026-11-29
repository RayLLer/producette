import 'server-only';
import { cache } from 'react';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { db, type Tx } from '@/lib/server/db';
import { accounts, identityVerifications, notifications } from '@/lib/server/db/generated/schema';
import { stripe } from '@/lib/server/stripe';
import { notify } from '@/lib/server/notifications';
import { requestLocale } from '@/lib/server/request-locale';
import {
  IDENTITY_DOCUMENT_OPTIONS,
  identityErrorKey,
  identityStatusFromEvent,
  shouldReuseSession,
  type IdentityErrorKey,
  type IdentityStatus,
} from '@/lib/domain/identity';
import type { Viewer } from '@/lib/server/auth';
import type { IncomingStripeEvent } from '@/lib/server/stripe/dispatch';

export interface IdentityState {
  verified: boolean;
  verifiedAt: string | null;
  latest: { status: IdentityStatus; errorKey: IdentityErrorKey | null } | null;
}

/** The viewer's verification state (once per request). */
export const getIdentityState = cache(async (userId: string): Promise<IdentityState> => {
  const [[account], [latest]] = await Promise.all([
    db.select({ verifiedAt: accounts.identityVerifiedAt }).from(accounts).where(eq(accounts.id, userId)),
    db
      .select({ status: identityVerifications.status, lastErrorCode: identityVerifications.lastErrorCode })
      .from(identityVerifications)
      .where(eq(identityVerifications.userId, userId))
      .orderBy(desc(identityVerifications.createdAt))
      .limit(1),
  ]);
  return {
    verified: Boolean(account?.verifiedAt),
    verifiedAt: account?.verifiedAt ?? null,
    latest: latest
      ? {
          status: latest.status as IdentityStatus,
          errorKey: latest.status === 'requires_input' ? identityErrorKey(latest.lastErrorCode) : null,
        }
      : null,
  };
});

/**
 * Before paying, getting paid, publishing or sending a quote (alcance 247): sends a person
 * without verification to the verification page.
 */
export async function requireVerified(viewer: Viewer): Promise<void> {
  const state = await getIdentityState(viewer.id);
  if (!state.verified) redirect(`/${await requestLocale()}/account/verification`);
}

export type StartResult = { kind: 'redirect'; url: string } | { kind: 'verified' } | { kind: 'processing' };

/**
 * Returns the Stripe page where the person verifies. The attempt row is written BEFORE calling
 * Stripe, and its id is the idempotency key, so a double click never creates two sessions.
 * An open session is reused. Stripe only charges completed verifications.
 */
export async function startIdentityVerification(viewer: Viewer, locale: 'es' | 'en'): Promise<StartResult> {
  const state = await getIdentityState(viewer.id);
  if (state.verified) return { kind: 'verified' };

  const [latest] = await db
    .select({ id: identityVerifications.id, status: identityVerifications.status, sessionId: identityVerifications.stripeSessionId })
    .from(identityVerifications)
    .where(eq(identityVerifications.userId, viewer.id))
    .orderBy(desc(identityVerifications.createdAt))
    .limit(1);

  if (latest?.status === 'processing') return { kind: 'processing' };
  if (latest?.sessionId && shouldReuseSession(latest.status as IdentityStatus)) {
    const session = await stripe.identity.verificationSessions.retrieve(latest.sessionId);
    if (session.status === 'requires_input' && session.url) return { kind: 'redirect', url: session.url };
  }

  const [attempt] = await db
    .insert(identityVerifications)
    .values({ userId: viewer.id })
    .returning({ id: identityVerifications.id });
  if (!attempt) throw new Error('identity_attempt_not_created');

  const session = await stripe.identity.verificationSessions.create(
    {
      type: 'document',
      options: { document: { ...IDENTITY_DOCUMENT_OPTIONS, allowed_types: [...IDENTITY_DOCUMENT_OPTIONS.allowed_types] } },
      provided_details: viewer.email ? { email: viewer.email } : undefined,
      metadata: { user_id: viewer.id, attempt_id: attempt.id },
      return_url: `${process.env.NEXT_PUBLIC_SITE_URL}/${locale}/account/verification`,
    },
    { idempotencyKey: `identity-${attempt.id}` },
  );

  await db
    .update(identityVerifications)
    .set({ stripeSessionId: session.id, status: session.status === 'requires_input' ? 'created' : 'processing' })
    .where(eq(identityVerifications.id, attempt.id));

  if (!session.url) throw new Error('identity_session_without_url');
  return { kind: 'redirect', url: session.url };
}

/**
 * Webhook handler for identity.verification_session.* (lib/server/stripe/dispatch.ts).
 * Idempotent and order-proof: a verified attempt is never downgraded. Sessions Producette did
 * not create (no matching row, or another user in the metadata) are ignored.
 */
export async function handleIdentityEvent(event: IncomingStripeEvent, tx: Tx): Promise<void> {
  const status = identityStatusFromEvent(event.type);
  if (!status) return;
  const session = (event.payload as { data?: { object?: IdentitySessionPayload } }).data?.object;
  if (!session?.id) throw new Error('identity_event_without_session');

  const [attempt] = await tx
    .select({ id: identityVerifications.id, userId: identityVerifications.userId, status: identityVerifications.status })
    .from(identityVerifications)
    .where(eq(identityVerifications.stripeSessionId, session.id))
    .for('update');
  if (!attempt || session.metadata?.user_id !== attempt.userId) return;
  if (attempt.status === 'verified' || attempt.status === status) return;

  await tx
    .update(identityVerifications)
    .set({
      status,
      lastErrorCode: status === 'requires_input' ? (session.last_error?.code ?? null) : null,
      verifiedAt: status === 'verified' ? sql`now()` : null,
    })
    .where(eq(identityVerifications.id, attempt.id));

  if (status === 'verified') {
    await tx
      .update(accounts)
      .set({ identityVerifiedAt: sql`coalesce(${accounts.identityVerifiedAt}, now())` })
      .where(eq(accounts.id, attempt.userId));
    // Web + email, like a failed attempt (decision of 2026-11-29): the review can take minutes
    // and the person may have left the page.
    await notify(tx, { userId: attempt.userId, kind: 'identity-verified', link: '/account/verification', email: true });
  }
  if (status === 'requires_input') {
    // The person has to act: notify on the web and by email, once. Several failed tries in a
    // row (Stripe lets the person retry on its page) do not pile up notices while one is unread.
    const [pending] = await tx
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, attempt.userId),
          eq(notifications.kind, 'identity-needs-input'),
          isNull(notifications.readAt),
        ),
      )
      .limit(1);
    if (pending) return;
    await notify(tx, {
      userId: attempt.userId,
      kind: 'identity-needs-input',
      link: '/account/verification',
      email: true,
    });
  }
}

interface IdentitySessionPayload {
  id: string;
  status?: string;
  metadata?: Record<string, string>;
  last_error?: { code?: string | null } | null;
}
