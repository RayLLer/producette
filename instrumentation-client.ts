// Sentry in the browser. Same rules as the server (docs/errores.md): no personal data,
// no Session Replay, only staging and production (or local with NEXT_PUBLIC_SENTRY_LOCAL=1).
// Only NEXT_PUBLIC_* variables written literally reach the browser.
import * as Sentry from '@sentry/nextjs';
import { SENTRY_DATA_COLLECTION, scrubEvent, sentryEnabled } from '@/lib/sentry-scrub';

const appEnv = process.env.NEXT_PUBLIC_APP_ENV;

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  enabled: sentryEnabled(appEnv, process.env.NEXT_PUBLIC_SENTRY_LOCAL),
  environment: appEnv,
  dataCollection: SENTRY_DATA_COLLECTION,
  tracesSampleRate: 0.1,
  beforeSend: (event) => scrubEvent(event),
  beforeSendTransaction: (event) => scrubEvent(event),
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
