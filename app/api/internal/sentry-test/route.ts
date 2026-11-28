import { appEnv } from '@/lib/app-env';
import { isCronAuthorized } from '@/lib/server/internal-auth';

// Paso 8 check: throws on purpose so the error shows up in Sentry with the environment tag.
// Outside production only, behind CRON_SECRET (npm run sentry:test). Sentry reports it through
// onRequestError in instrumentation.ts.
export async function POST(request: Request) {
  if (appEnv === 'production') return new Response('not found', { status: 404 });
  if (!isCronAuthorized(request)) return new Response('unauthorized', { status: 401 });
  throw new Error(`Sentry test error (${appEnv}) ${new Date().toISOString()}`);
}
