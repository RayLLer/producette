// Sentry for the Node.js runtime (route handlers, Server Components, Server Actions).
// Loaded from instrumentation.ts. Rules in docs/errores.md: no personal data, only staging
// and production (or local with SENTRY_LOCAL=1), environment from lib/app-env.ts.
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
