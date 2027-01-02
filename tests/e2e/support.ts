import path from 'node:path';
import type { Page } from '@playwright/test';

// Shared helpers of the e2e tests (docs: tests/e2e/README.md).
try {
  process.loadEnvFile('.env.local');
} catch {
  // env provided externally
}

/** Seed test users (scripts/seed.ts). All onboarded; never real people. */
export const SEED_USERS = ['cliente1', 'cliente2', 'host1', 'fundador1', 'soporte1', 'finanzas1', 'admin1'] as const;
export type SeedUser = (typeof SEED_USERS)[number];

export const hasSeed = Boolean(process.env.SEED_EMAIL && process.env.SEED_PASSWORD);

export function seedEmail(user: SeedUser): string {
  const [local, domain] = process.env.SEED_EMAIL!.split('@');
  return `${local}+${user}@${domain}`;
}

/**
 * Session saved by auth.setup.ts for a seed user. Use it with
 * `test.use({ storageState: authFile('host1') })` instead of logging in through the form.
 */
export function authFile(user: SeedUser): string {
  return path.join(__dirname, '.auth', `${user}.json`);
}

/**
 * Hosts with verified identity during the whole run (hosts.setup.ts sets it, hosts.teardown.ts
 * restores the seed's value). Specs don't change it themselves: parallel workers would undo it.
 */
export const VERIFIED_HOSTS: SeedUser[] = ['host1', 'fundador1'];
export const verifiedHostsFile = path.join(__dirname, '.auth', 'verified-hosts.json');

/** Logs in through the form. Only for tests about the login itself or that sign out. */
export async function loginThroughForm(page: Page, user: SeedUser, next = ''): Promise<void> {
  await page.goto(`/es/login${next}`);
  await page.waitForLoadState('networkidle');
  await page.locator('#email').fill(seedEmail(user));
  await page.locator('#password').fill(process.env.SEED_PASSWORD!);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 60_000 });
}

/** True when the page scrolls sideways (CLAUDE.md: the page never does). */
export function scrollsSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

/**
 * Removes the contracts (N8) of a test listing before its quotes: signatures, rows and their PDFs
 * in the private bucket. `sql` runs one query on the owner connection. A PDF rendered after the
 * response may still be on its way: wait a moment so it's removed too.
 */
export async function removeContracts(sql: (text: string, values?: unknown[]) => Promise<Record<string, unknown>[]>, listingId: string): Promise<void> {
  const ids = (await sql('select id from public.contracts where listing_id = $1', [listingId])).map((r) => r.id as string);
  if (ids.length === 0) return;
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  const { createClient } = await import('@supabase/supabase-js');
  const bucket = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } }).storage.from('contracts');
  await sql('delete from public.contract_signatures where contract_id = any($1)', [ids]);
  await sql('delete from public.payments where contract_id = any($1)', [ids]);
  await sql('delete from public.contracts where id = any($1)', [ids]);
  await bucket.remove(ids.map((id) => `${id}/v1.pdf`));
}
