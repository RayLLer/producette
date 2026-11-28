// Sentry for the edge runtime. The proxy runs on Node in Next.js 16, so today nothing uses
// edge; kept so a future edge route is covered by the same rules as sentry.server.config.ts.
import * as Sentry from '@sentry/nextjs';
import { appEnv } from '@/lib/app-env';
import { SENTRY_DATA_COLLECTION, scrubEvent, sentryEnabled } from '@/lib/sentry-scrub';

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  enabled: sentryEnabled(appEnv, process.env.SENTRY_LOCAL),
  environment: appEnv,
  dataCollection: SENTRY_DATA_COLLECTION,
  tracesSampleRate: 0.1,
  beforeSend: (event) => scrubEvent(event),
  beforeSendTransaction: (event) => scrubEvent(event),
});
