import 'server-only';
import { and, asc, eq, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { db } from '@/lib/server/db';
import { accounts, emailOutbox, usersInAuth } from '@/lib/server/db/generated/schema';
import { appEnv } from '@/lib/app-env';
import { EMAIL_MAX_ATTEMPTS, emailRetryDelayMs, type EmailLocale } from '@/lib/domain/email-rules';
import { EMAIL_TEMPLATES } from '@/emails';
import { EmailError, sendEmail, type SendEmailResult } from '@/lib/server/email';
import type { Tx } from '@/lib/server/db';
import { JOB_BATCH_SIZE, type Job } from '@/lib/server/jobs/types';

/** While a sweep sends a row, other sweeps skip it. Expires on its own if the function dies. */
const LEASE_SECONDS = 120;
/** Emails per run: sending is a network call per row, well under the 60 s function limit. */
const OUTBOX_BATCH = Math.min(20, JOB_BATCH_SIZE);

/**
 * Queues an email that must not be lost. Call it INSIDE the transaction that changes the
 * state (contract ready, payment confirmed, release, refund, dispute): if the transaction
 * rolls back, no email; if it commits, the email will go out. `dedupeKey` (`<event>/<id>`)
 * makes enqueuing the same logical email twice a no-op.
 */
export async function enqueueEmail(
  tx: Tx,
  email: {
    template: keyof typeof EMAIL_TEMPLATES;
    toUserId: string;
    dedupeKey: string;
    props?: Record<string, unknown>;
    /** Wait before the first attempt (for example, the chat email: lib/domain/chat.ts). */
    delaySeconds?: number;
  },
): Promise<void> {
  await tx
    .insert(emailOutbox)
    .values({
      template: email.template,
      toUserId: email.toUserId,
      dedupeKey: email.dedupeKey,
      props: email.props ?? {},
      ...(email.delaySeconds ? { nextAttemptAt: sql`now() + make_interval(secs => ${email.delaySeconds})` } : {}),
    })
    .onConflictDoNothing({ target: emailOutbox.dedupeKey });
}

type Sender = typeof sendEmail;

/**
 * Sends due outbox rows. Pattern (docs/emails.md):
 * 1. A short transaction leases up to OUTBOX_BATCH pending rows with FOR UPDATE SKIP LOCKED.
 * 2. Each email is sent OUTSIDE any transaction, with idempotency key outbox/<id>, so a retry
 *    after a crash never sends it twice.
 * 3. Each row is closed: sent, skipped, retried later (backoff) or failed.
 * `send` is injectable for tests. Returns the ids it handled.
 */
export async function sendEmailOutbox(options: { send?: Sender } = {}): Promise<string[]> {
  const send = options.send ?? sendEmail;

  const claimed = await db.transaction(async (tx) => {
    const due = await tx
      .select({ id: emailOutbox.id })
      .from(emailOutbox)
      .where(
        and(
          eq(emailOutbox.status, 'pending'),
          lte(emailOutbox.nextAttemptAt, sql`now()`),
          or(isNull(emailOutbox.leaseUntil), lt(emailOutbox.leaseUntil, sql`now()`)),
        ),
      )
      .orderBy(asc(emailOutbox.nextAttemptAt))
      .limit(OUTBOX_BATCH)
      .for('update', { skipLocked: true });
    if (due.length === 0) return [];

    return tx
      .update(emailOutbox)
      .set({
        leaseUntil: sql`now() + make_interval(secs => ${LEASE_SECONDS})`,
        attempts: sql`${emailOutbox.attempts} + 1`,
      })
      .where(inArray(emailOutbox.id, due.map((r) => r.id)))
      .returning({
        id: emailOutbox.id,
        template: emailOutbox.template,
        toUserId: emailOutbox.toUserId,
        props: emailOutbox.props,
        attempts: emailOutbox.attempts,
      });
  });

  for (const row of claimed) {
    await deliver(row, send);
  }
  return claimed.map((r) => r.id);
}

async function deliver(
  row: { id: string; template: string; toUserId: string; props: unknown; attempts: number },
  send: Sender,
) {
  const [recipient] = await db
    .select({
      email: usersInAuth.email,
      locale: accounts.preferredLocale,
      anonymizedAt: accounts.anonymizedAt,
    })
    .from(accounts)
    .innerJoin(usersInAuth, eq(usersInAuth.id, accounts.id))
    .where(eq(accounts.id, row.toUserId));

  if (!recipient || recipient.anonymizedAt || !recipient.email) {
    return close(row.id, { status: 'skipped', skipReason: recipient?.anonymizedAt ? 'account_anonymized' : 'no_email' });
  }

  const render = EMAIL_TEMPLATES[row.template];
  if (!render) return close(row.id, { status: 'failed', lastError: 'unknown_template' });

  const locale: EmailLocale = recipient.locale === 'en' ? 'en' : 'es';
  const { subject, react } = render(
    { locale, nonProduction: appEnv !== 'production', siteUrl: process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000' },
    (row.props ?? {}) as Record<string, unknown>,
  );

  let result: SendEmailResult;
  try {
    result = await send({
      to: recipient.email,
      subject,
      react,
      idempotencyKey: `outbox/${row.id}`,
      tags: [{ name: 'template', value: row.template }],
    });
  } catch (err) {
    const code = err instanceof EmailError ? err.code : 'send_error';
    const retryable = err instanceof EmailError ? err.retryable : true;
    if (retryable && row.attempts < EMAIL_MAX_ATTEMPTS) {
      return close(row.id, {
        status: 'pending',
        lastError: code,
        nextAttemptAt: new Date(Date.now() + emailRetryDelayMs(row.attempts)).toISOString(),
      });
    }
    console.error(`[email] outbox ${row.id} failed (${code}) after ${row.attempts} attempts`);
    return close(row.id, { status: 'failed', lastError: code });
  }

  if (result.status === 'blocked') {
    return close(row.id, { status: 'skipped', skipReason: 'not_in_allowlist' });
  }
  return close(row.id, { status: 'sent', resendId: result.id, sentAt: sql`now()` });
}

async function close(
  id: string,
  changes: {
    status: 'pending' | 'sent' | 'skipped' | 'failed';
    lastError?: string;
    skipReason?: string;
    resendId?: string;
    sentAt?: ReturnType<typeof sql>;
    nextAttemptAt?: string;
  },
) {
  await db
    .update(emailOutbox)
    .set({ ...changes, leaseUntil: null })
    .where(and(eq(emailOutbox.id, id), eq(emailOutbox.status, 'pending')));
}

export const sendEmailOutboxJob: Job = {
  name: 'send-email-outbox',
  run: async () => (await sendEmailOutbox()).length,
};
