import { expect, test } from '@playwright/test';
import { Client } from 'pg';

try {
  process.loadEnvFile('.env.local');
} catch {
  // env provided externally
}

// Host's own link: /r/<code> lands on the sign-up with "Te invitó {Host}". Does not create
// accounts: attribution at onboarding is covered by tests/rls/referral.rls.test.ts.
let code = '';

test.beforeAll(async () => {
  if (!process.env.DATABASE_URL || !process.env.SEED_EMAIL) return;
  const [local, domain] = process.env.SEED_EMAIL.split('@');
  const pg = new Client({ connectionString: process.env.DATABASE_URL });
  await pg.connect();
  const { rows } = await pg.query(
    `select p.referral_code from public.profiles p join auth.users u on u.id = p.user_id
     where u.email = $1 and p.segment = 'host'`,
    [`${local}+host1@${domain}`],
  );
  await pg.end();
  code = rows[0]?.referral_code ?? '';
});

test.describe('enlace propio del Host', () => {
  test.skip(!process.env.SEED_EMAIL || !process.env.DATABASE_URL, 'sin usuarios del seed');

  test('el enlace lleva al registro con el aviso de quién invita', async ({ page, context }) => {
    test.setTimeout(120_000);
    expect(code).toMatch(/^[a-z0-9]{8,16}$/);

    await page.goto(`/es/r/${code}`);
    await expect(page).toHaveURL(/\/es\/sign-up$/, { timeout: 60_000 });
    await expect(page.getByRole('status').filter({ hasText: 'Te invitó Host Uno' })).toBeVisible();
    const cookie = (await context.cookies()).find((c) => c.name === 'producette_ref');
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.value.startsWith(`${code}.`)).toBe(true);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);

    // Without language, the proxy picks one and the link still works.
    await page.goto(`/r/${code}`);
    await expect(page).toHaveURL(/\/(es|en)\/sign-up$/, { timeout: 60_000 });

    // English page.
    await page.goto(`/en/r/${code}`);
    await expect(page.getByText('Host Uno invited you')).toBeVisible({ timeout: 60_000 });
  });

  test('un código inventado lleva al registro sin aviso y no borra el clic anterior', async ({ page, context }) => {
    test.setTimeout(120_000);
    await page.goto(`/es/r/${code}`);
    await expect(page).toHaveURL(/\/es\/sign-up$/, { timeout: 60_000 });
    await page.goto('/es/r/zzzzzzzzzz');
    await expect(page).toHaveURL(/\/es\/sign-up$/, { timeout: 60_000 });
    // The earlier click (host1) is still there and still shown.
    await expect(page.getByText('Te invitó Host Uno')).toBeVisible();
    await context.clearCookies();
    await page.goto('/es/r/zzzzzzzzzz');
    await expect(page.locator('h1')).toHaveText('Crear cuenta', { timeout: 60_000 });
    await expect(page.getByText(/Te invitó/)).toHaveCount(0);
  });

  test('el Host ve su enlace en el Panel del Host', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const [local, domain] = process.env.SEED_EMAIL!.split('@');
    const user = testInfo.project.name === 'telefono' ? 'fundador1' : 'host1';
    await page.goto('/es/login');
    await page.waitForLoadState('networkidle');
    await page.locator('#email').fill(`${local}+${user}@${domain}`);
    await page.locator('#password').fill(process.env.SEED_PASSWORD!);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 60_000 });

    await page.goto('/es/host');
    const card = page.getByRole('region', { name: 'Tu enlace propio' });
    await expect(card).toBeVisible({ timeout: 60_000 });
    await expect(card.locator('code')).toHaveText(/\/r\/[a-z0-9]{8,16}$/);
    await expect(card.getByRole('button', { name: 'Copiar enlace' })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });
});
