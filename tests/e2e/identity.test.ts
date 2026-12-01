import { expect, test } from '@playwright/test';

try {
  process.loadEnvFile('.env.local');
} catch {
  // env provided externally
}

// Seed test users (onboarded, not verified). The button creates a real Stripe sandbox session,
// which costs nothing unless it is completed.
test.describe('verificación de identidad', () => {
  test.skip(!process.env.SEED_EMAIL || !process.env.SEED_PASSWORD, 'sin usuarios del seed');

  test('sin verificar, la página explica qué se pide y el botón lleva a Stripe', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const [local, domain] = process.env.SEED_EMAIL!.split('@');
    const user = testInfo.project.name === 'telefono' ? 'cliente2' : 'cliente1';
    await page.goto('/es/login');
    await page.waitForLoadState('networkidle');
    await page.locator('#email').fill(`${local}+${user}@${domain}`);
    await page.locator('#password').fill(process.env.SEED_PASSWORD!);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 60_000 });

    await page.goto('/es/account/verification');
    await expect(page.locator('h1')).toHaveText('Verificación de identidad');
    await expect(page.getByText('Identidad sin verificar')).toHaveCount(0); // the badge lives in Mi perfil
    await expect(page.getByText(/licencia de conducir, documento nacional o pasaporte/)).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);

    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Verificar mi identidad' }).click();
    // Stripe's page can load slowly: arriving there is enough.
    await page.waitForURL(/^https:\/\/verify\.stripe\.com\//, { timeout: 60_000, waitUntil: 'commit' });
  });
});
