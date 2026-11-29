// Dev only: copies the current Stripe CLI signing secret into .env.local (the three
// STRIPE_*_WEBHOOK_SECRET variables) without printing it. The CLI secret changes when the CLI
// login is renewed (about every 90 days); if local webhooks start answering 400 ("invalid
// signature"), run: npm run stripe:secret  and restart npm run dev.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

let secret;
try {
  secret = execFileSync('stripe', ['listen', '--print-secret'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
} catch {
  console.error('[stripe:secret] No se pudo ejecutar "stripe listen --print-secret". ¿Está instalado el Stripe CLI y con sesión (stripe login)?');
  process.exit(1);
}
if (!secret.startsWith('whsec_')) {
  console.error('[stripe:secret] El Stripe CLI no devolvió un secreto de firma.');
  process.exit(1);
}

let env = readFileSync('.env.local', 'utf8');
for (const key of ['STRIPE_WEBHOOK_SECRET', 'STRIPE_CONNECT_WEBHOOK_SECRET', 'STRIPE_V2_WEBHOOK_SECRET']) {
  const line = new RegExp(`^${key}=.*$`, 'm');
  env = line.test(env) ? env.replace(line, `${key}=${secret}`) : `${env.trimEnd()}\n${key}=${secret}\n`;
}
writeFileSync('.env.local', env);
console.log('[stripe:secret] Secretos de webhook actualizados en .env.local. Reinicia npm run dev.');
