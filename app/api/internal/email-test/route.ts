import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { appEnv } from '@/lib/app-env';
import { isCronAuthorized } from '@/lib/server/internal-auth';
import { sendEmail, EmailError } from '@/lib/server/email';
import { testEmail } from '@/emails/test-email';

// Dev/staging only: sends the infrastructure test email through lib/server/email.ts, so the
// allowlist and Resend can be checked (npm run email:test). Does not exist in production.
const Body = z.object({ to: z.email(), locale: z.enum(['es', 'en']).default('es') });

export async function POST(request: Request) {
  if (appEnv === 'production') return new Response('not found', { status: 404 });
  if (!isCronAuthorized(request)) return new Response('unauthorized', { status: 401 });

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'invalid_body' }, { status: 400 });

  const { subject, react } = testEmail(parsed.data.locale, { nonProduction: true });
  try {
    const result = await sendEmail({
      to: parsed.data.to,
      subject,
      react,
      idempotencyKey: `test-email/${randomUUID()}`,
      tags: [{ name: 'template', value: 'test' }],
    });
    return Response.json(result);
  } catch (err) {
    const code = err instanceof EmailError ? err.code : 'send_error';
    return Response.json({ status: 'error', code }, { status: 502 });
  }
}
