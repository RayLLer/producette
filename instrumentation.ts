import * as Sentry from '@sentry/nextjs';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    // Triggers env validation and startup protections at server boot and during build.
    await import('./lib/env');
    await import('./sentry.server.config');
  }
  if (process.env.NEXT_RUNTIME === 'edge') {
    await import('./sentry.edge.config');
  }
}

// Errors in Server Components, Server Actions, route handlers and the proxy.
export const onRequestError = Sentry.captureRequestError;
