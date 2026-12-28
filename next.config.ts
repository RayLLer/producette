import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';
import { withSentryConfig } from '@sentry/nextjs/config';

// ── Build-time env validation ─────────────────────────────────────────────────
// Runs at the start of `next build` and `next dev` before any page is generated.
// Runtime validation (startup protections) is in lib/env.ts via instrumentation.ts.

const REQUIRED_ENV: Array<[string, string]> = [
  ['NEXT_PUBLIC_SITE_URL', 'URL base del entorno'],
  ['NEXT_PUBLIC_APP_ENV', '"local", "staging" o "production"'],
  ['NEXT_PUBLIC_SUPABASE_URL', 'URL del proyecto Supabase'],
  ['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'Clave publicable de Supabase'],
  ['NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', 'Clave publicable de Stripe (pk_test_...)'],
  ['SUPABASE_SECRET_KEY', 'Clave secreta de Supabase (sb_secret_...)'],
  ['DATABASE_URL', 'URL del pooler de Supabase (puerto 6543)'],
  ['STRIPE_SECRET_KEY', 'Clave secreta de Stripe (sk_test_...)'],
  ['CRON_SECRET', 'Secreto para /api/internal (mín. 32 chars)'],
];

const missing = REQUIRED_ENV.filter(([key]) => !process.env[key]).map(
  ([key, desc]) => `  ${key} — ${desc}`,
);

if (missing.length > 0) {
  throw new Error(
    `[env] Faltan variables de entorno obligatorias en este build:\n${missing.join('\n')}\n\n` +
      `Copia .env.example a .env.local y rellena los valores.`,
  );
}

// ── Next.js config ────────────────────────────────────────────────────────────

const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

const nextConfig: NextConfig = {
  // Contracts are rendered to PDF on the server (lib/server/contracts/render.tsx); the package and
  // its font engine load from node_modules instead of being bundled.
  serverExternalPackages: ['@react-pdf/renderer'],
  // Its Geist fonts are read by path (process.cwd()), which the tracer can't follow: they go with
  // every server route, since any action that accepts a quote, and sweep, renders a contract.
  outputFileTracingIncludes: {
    '/**': ['./lib/server/contracts/fonts/*.ttf'],
  },
};

// Sentry wraps everything (docs/errores.md). Source maps are uploaded only when
// SENTRY_AUTH_TOKEN exists (Vercel builds, Paso 9); local and CI builds skip the upload.
const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN;

export default withSentryConfig(withNextIntl(nextConfig), {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: sentryAuthToken,
  sourcemaps: { disable: !sentryAuthToken },
  silent: !process.env.CI,
  telemetry: false,
});
