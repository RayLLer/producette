'use client';

// Last-resort error page, when a root layout itself fails. It replaces the whole document,
// so it cannot use next-intl: the short message is in both languages. Reports to Sentry.
import * as Sentry from '@sentry/nextjs';
import { useEffect } from 'react';

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="es">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', background: '#F4F4F5', color: '#0D0F14' }}>
        <main style={{ maxWidth: 480, margin: '0 auto', padding: '64px 16px' }}>
          <h1 style={{ fontSize: 22 }}>Algo salió mal · Something went wrong</h1>
          <p>Vuelve a intentarlo en unos minutos. · Please try again in a few minutes.</p>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- the app shell is gone; a full reload is intended */}
          <a href="/" style={{ color: '#0D0F14' }}>Producette</a>
        </main>
      </body>
    </html>
  );
}
