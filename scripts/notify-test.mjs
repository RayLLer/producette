// Dev only: creates the test notification for an account through the local server.
//   npm run notify:test -- you@example.com            (bell only)
//   npm run notify:test -- you@example.com --email    (bell + email, sent by the next sweep)
try {
  process.loadEnvFile('.env.local');
} catch {
  // env provided externally
}

const args = process.argv.slice(2);
const email = args.find((a) => !a.startsWith('--'));
const withEmail = args.includes('--email');
if (!email) {
  console.error('Uso: npm run notify:test -- <email> [--email]');
  process.exit(1);
}
const url = new URL('/api/internal/notification-test', process.env.SWEEP_BASE_URL ?? 'http://localhost:3000');
if (url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname)) {
  console.error(`[notify:test] Solo se llama a http://localhost. URL rechazada: ${url.origin}`);
  process.exit(1);
}

try {
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.CRON_SECRET}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, withEmail }),
  });
  console.log(`[notify:test] ${res.status} ${await res.text()}`);
  if (res.ok && withEmail) console.log('[notify:test] El email sale con el próximo sweep: npm run sweep');
  process.exitCode = res.ok ? 0 : 1;
} catch (err) {
  console.error(`[notify:test] sin respuesta de ${url.origin} (${err.cause?.code ?? err.name}). ¿Está corriendo npm run dev?`);
  process.exitCode = 1;
}
