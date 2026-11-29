import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { appEnv } from '@/lib/app-env';
import { isCronAuthorized } from '@/lib/server/internal-auth';
import { db } from '@/lib/server/db';
import { usersInAuth } from '@/lib/server/db/generated/schema';
import { notify } from '@/lib/server/notifications';

// Dev/staging only (npm run notify:test): creates the test notification for an account, and
// queues its email when asked (sent by the next sweep). Does not exist in production.
const Body = z.object({ email: z.email(), withEmail: z.boolean().default(false) });

export async function POST(request: Request) {
  if (appEnv === 'production') return new Response('not found', { status: 404 });
  if (!isCronAuthorized(request)) return new Response('unauthorized', { status: 401 });

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'invalid_body' }, { status: 400 });

  const [user] = await db
    .select({ id: usersInAuth.id })
    .from(usersInAuth)
    .where(eq(usersInAuth.email, parsed.data.email.toLowerCase()));
  if (!user) return Response.json({ error: 'user_not_found' }, { status: 404 });

  const id = await db.transaction((tx) =>
    notify(tx, { userId: user.id, kind: 'test', link: '/notifications', email: parsed.data.withEmail }),
  );
  return Response.json({ status: 'created', id, emailQueued: parsed.data.withEmail });
}
