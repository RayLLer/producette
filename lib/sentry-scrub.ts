/**
 * What may reach Sentry (docs/errores.md). Shared by the browser, server and edge configs,
 * so no 'server-only' and no Sentry import (pure, unit-tested).
 * - (with SENTRY_DATA_COLLECTION, below) No cookies, request bodies, query strings, auth or forwarding headers.
 * - The user is reduced to its id.
 * - Email addresses are replaced in messages, exceptions, breadcrumbs and URLs.
 * Breadcrumb data (URLs, fetch bodies) is dropped entirely.
 */

const EMAIL = /[^\s@/?&=:"']+@[^\s@/?&=:"']+\.[^\s@/?&=:"']+/g;
const KEEP_HEADERS = new Set(['user-agent', 'accept-language', 'referer', 'content-type']);

interface ScrubbableEvent {
  message?: string;
  request?: {
    url?: string;
    cookies?: unknown;
    data?: unknown;
    query_string?: unknown;
    headers?: Record<string, string>;
    [key: string]: unknown;
  };
  user?: { id?: string | number; [key: string]: unknown };
  exception?: { values?: { value?: string; [key: string]: unknown }[] };
  breadcrumbs?: { message?: string; data?: unknown; [key: string]: unknown }[];
  [key: string]: unknown;
}

export function scrubEvent<T extends object>(input: T): T | null {
  const event = input as ScrubbableEvent;
  if (event.request) {
    delete event.request.cookies;
    delete event.request.data;
    delete event.request.query_string;
    if (event.request.url) event.request.url = maskEmails(event.request.url);
    if (event.request.headers) {
      const headers = Object.fromEntries(
        Object.entries(event.request.headers).filter(([name]) => KEEP_HEADERS.has(name.toLowerCase())),
      );
      event.request.headers = headers;
    }
  }
  if (event.user) event.user = event.user.id === undefined ? {} : { id: event.user.id };
  if (event.message) event.message = maskEmails(event.message);
  event.exception?.values?.forEach((v) => {
    if (v.value) v.value = maskEmails(v.value);
  });
  event.breadcrumbs?.forEach((b) => {
    if (b.message) b.message = maskEmails(b.message);
    delete b.data;
  });
  return input;
}

function maskEmails(text: string): string {
  return text.replace(EMAIL, '[email]');
}

/** Sentry only runs in staging and production (5,000 errors/month on the free plan),
 *  or locally with SENTRY_LOCAL=1 to test it. */
export function sentryEnabled(appEnv: string | undefined, localFlag: string | undefined): boolean {
  return appEnv === 'staging' || appEnv === 'production' || (appEnv === 'local' && localFlag === '1');
}

/**
 * Sentry 11 replaced `sendDefaultPii` with `dataCollection`, whose defaults COLLECT user info,
 * cookies, headers, query params, request/response bodies, local variables and DB query data.
 * Producette turns every category off; only four harmless request headers are kept.
 * scrubEvent stays as a second layer.
 */
export const SENTRY_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: { allow: [...KEEP_HEADERS] }, response: false },
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
};
