// Dev only: sends the test email through the local server (lib/server/email.ts).
//   npm run email:test -- you@example.com        (Spanish)
//   npm run email:test -- you@example.com en     (English)
// Outside EMAIL_ALLOWLIST the server blocks it and logs "[email] blocked outside production".
try {
  process.loadEnvFile('.env.local');
} catch {
  // env provided externally
}

const [to, locale = 'es'] = process.argv.slice(2);
if (!to) {
  console.error('Uso: npm run email:test -- <email> [es|en]');
  process.exit(1);
}
const base = process.env.SWEEP_BASE_URL ?? 'http://localhost:3000';
const url = new URL('/api/internal/email-test', base);
if (url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname)) {
  console.error(`[email:test] Solo se llama a http://localhost. URL rechazada: ${url.origin}`);
  process.exit(1);
}

try {
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.CRON_SECRET}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ to, locale }),
  });
  console.log(`[email:test] ${res.status} ${await res.text()}`);
  process.exitCode = res.ok ? 0 : 1;
} catch (err) {
  console.error(`[email:test] sin respuesta de ${url.origin} (${err.cause?.code ?? err.name}). ¿Está corriendo npm run dev?`);
  process.exitCode = 1;
}
