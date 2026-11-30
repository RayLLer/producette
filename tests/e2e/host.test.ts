import { expect, test } from '@playwright/test';

try {
  process.loadEnvFile('.env.local');
} catch {
  // env provided externally
}

// Seed Hosts (Host profile, onboarded): host1 on desktop, fundador1 on the phone, so parallel
// projects never share a session or the active mode. Does not click "Configurar cobros": that
// would create a real Stripe sandbox account for the seed user.
test.describe('Panel del Host', () => {
  test.skip(!process.env.SEED_EMAIL || !process.env.SEED_PASSWORD, 'sin usuarios del seed');

  test('cambiar a Modo Host lleva al panel con sus pasos y volver lleva a Mi cuenta', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const phone = testInfo.project.name === 'telefono';
    const [local, domain] = process.env.SEED_EMAIL!.split('@');
    await page.goto('/es/login');
    await page.waitForLoadState('networkidle');
    await page.locator('#email').fill(`${local}+${phone ? 'fundador1' : 'host1'}@${domain}`);
    await page.locator('#password').fill(process.env.SEED_PASSWORD!);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 60_000 });

    await page.goto('/es/pricing');
    await page.waitForLoadState('networkidle');
    if (phone) {
      await page.getByRole('button', { name: 'Menú de cuenta' }).click();
      await page.getByRole('menuitem', { name: 'Cambiar a Modo Host' }).click();
    } else {
      await page.getByRole('group', { name: 'Cambiar de modo' }).getByRole('button', { name: 'Host' }).click();
    }
    await expect(page).toHaveURL(/\/es\/host$/, { timeout: 90_000 });
    await expect(page.locator('h1')).toHaveText('Panel del Host');
    const steps = page.getByRole('list', { name: 'Pasos para empezar' });
    await expect(steps.getByRole('heading', { name: 'Verifica tu identidad' })).toBeVisible();
    await expect(steps.getByRole('heading', { name: 'Configura tus cobros' })).toBeVisible();
    await expect(steps.getByRole('heading', { name: 'Publica tu espacio o servicio' })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);

    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Menú de cuenta' }).click();
    await expect(page.getByRole('menuitem', { name: 'Panel del Host' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Cambiar a Modo Cliente' }).click();
    await expect(page).toHaveURL(/\/es\/account$/, { timeout: 90_000 });
  });

  test('sin perfil Host, /host lleva a Publica tu espacio', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const [local, domain] = process.env.SEED_EMAIL!.split('@');
    const user = testInfo.project.name === 'telefono' ? 'cliente2' : 'cliente1';
    await page.goto('/en/login');
    await page.waitForLoadState('networkidle');
    await page.locator('#email').fill(`${local}+${user}@${domain}`);
    await page.locator('#password').fill(process.env.SEED_PASSWORD!);
    await page.getByRole('button', { name: 'Log in', exact: true }).click();
    await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 60_000 });

    await page.goto('/en/host');
    await expect(page).toHaveURL(/\/en\/become-a-host$/, { timeout: 90_000 });
    await expect(page.getByRole('button', { name: 'Become a Host' })).toBeEnabled();
  });
});
