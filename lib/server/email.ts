import 'server-only';
import type { ReactElement } from 'react';
import { Resend } from 'resend';
import { serverEnv } from '@/lib/env';
import { appEnv } from '@/lib/app-env';
import { isAllowedRecipient, isRetryableEmailError } from '@/lib/domain/email-rules';

/**
 * The ONLY way Producette sends email (docs/emails.md). Nothing else imports `resend`.
 * - Outside production, recipients not in EMAIL_ALLOWLIST are logged (key only, no address,
 *   no content) and not sent.
 * - Every call carries an idempotency key `<event>/<id>`: Resend never sends the same key
 *   twice within 24 h.
 * - The Resend SDK does not throw on API errors; this function turns them into EmailError.
 * Emails that must not be lost go through email_outbox (lib/server/emails/outbox.ts).
 */

export class EmailError extends Error {
  constructor(
    readonly code: string,
    readonly statusCode: number | null,
    readonly retryable: boolean,
  ) {
    super(`email_error:${code}`);
    this.name = 'EmailError';
  }
}

export type SendEmailResult = { status: 'sent'; id: string } | { status: 'blocked' };

let client: Resend | undefined;

export async function sendEmail(params: {
  to: string;
  subject: string;
  react: ReactElement;
  idempotencyKey: string;
  tags?: { name: string; value: string }[];
}): Promise<SendEmailResult> {
  if (appEnv !== 'production' && !isAllowedRecipient(params.to, serverEnv.EMAIL_ALLOWLIST)) {
    console.info(`[email] blocked outside production: ${params.idempotencyKey} (recipient not in EMAIL_ALLOWLIST)`);
    return { status: 'blocked' };
  }

  const apiKey = serverEnv.RESEND_API_KEY;
  const from = serverEnv.EMAIL_FROM;
  if (!apiKey) throw new EmailError('missing_api_key', null, false);
  if (!from) throw new EmailError('missing_from', null, false);
  client ??= new Resend(apiKey);

  let response: Awaited<ReturnType<Resend['emails']['send']>>;
  try {
    response = await client.emails.send(
      { from, to: [params.to], subject: params.subject, react: params.react, tags: params.tags },
      { idempotencyKey: params.idempotencyKey },
    );
  } catch {
    throw new EmailError('network_error', null, true);
  }

  const { data, error } = response;
  if (error) {
    throw new EmailError(error.name, error.statusCode, isRetryableEmailError(error.statusCode, error.name));
  }
  return { status: 'sent', id: data.id };
}
