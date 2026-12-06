import { expect, test } from '@playwright/test';
import { Client } from 'pg';
import { authFile, hasSeed, seedEmail } from './support';

// Host's own link (N2): /r/<code> lands on the sign-up with "Te invitó {Host}". Does not create
// accounts: attribution at onboarding is covered by tests/rls/referral.rls.test.ts.
let code = '';

test.beforeAll(async () => {
  if (!process.env.DATABASE_URL || !hasSeed) return;
  const pg = new Client({ connectionString: process.env.DATABASE_URL });
  await pg.connect();
  const { rows } = await pg.query(
    `select p.referral_code from public.profiles p join auth.users u on u.id = p.user_id
     where u.email = $1 and p.segment = 'host'`,
    [seedEmail('host1')],
  );
  await pg.end();
  code = rows[0]?.referral_code ?? '';
});

test.describe('enlace propio del Host', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');

  test('el enlace lleva al registro con el aviso de quién invita', async ({ page, context }) => {
    expect(code).toMatch(/^[a-z0-9]{8,16}$/);

    await page.goto(`/es/r/${code}`);
    await expect(page).toHaveURL(/\/es\/sign-up$/);
    await expect(page.getByRole('status').filter({ hasText: 'Te invitó Host Uno' })).toBeVisible();
    const cookie = (await context.cookies()).find((c) => c.name === 'producette_ref');
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.value.startsWith(`${code}.`)).toBe(true);

    // Without language, the proxy picks one and the link still works.
    await page.goto(`/r/${code}`);
    await expect(page).toHaveURL(/\/(es|en)\/sign-up$/);

    // English page.
    await page.goto(`/en/r/${code}`);
    await expect(page.getByText('Host Uno invited you')).toBeVisible();
  });

  test('un código inventado lleva al registro sin aviso y no borra el clic anterior', async ({ page, context }) => {
    await page.goto(`/es/r/${code}`);
    await expect(page).toHaveURL(/\/es\/sign-up$/);
    await page.goto('/es/r/zzzzzzzzzz');
    await expect(page).toHaveURL(/\/es\/sign-up$/);
    // The earlier click (host1) is still there and still shown.
    await expect(page.getByText('Te invitó Host Uno')).toBeVisible();
    await context.clearCookies();
    await page.goto('/es/r/zzzzzzzzzz');
    await expect(page.locator('h1')).toHaveText('Crear cuenta');
    await expect(page.getByText(/Te invitó/)).toHaveCount(0);
  });

  test.describe('Panel del Host', () => {
    test.use({ storageState: authFile('host1') });
    test('el Host ve su enlace', async ({ page }) => {
      await page.goto('/es/host');
      const card = page.getByRole('region', { name: 'Tu enlace propio' });
      await expect(card).toBeVisible();
      await expect(card.locator('code')).toHaveText(/\/r\/[a-z0-9]{8,16}$/);
      await expect(card.getByRole('button', { name: 'Copiar enlace' })).toBeVisible();
    });
  });
});
