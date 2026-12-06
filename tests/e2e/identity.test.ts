import { expect, test } from '@playwright/test';
import { authFile, hasSeed } from './support';

// Identity verification (N2) with cliente1 (onboarded, not verified). The button creates a real
// Stripe sandbox session, which costs nothing unless it is completed. Layout: responsive.test.ts.
test.describe('verificación de identidad', () => {
  test.skip(!hasSeed, 'sin usuarios del seed');
  test.use({ storageState: authFile('cliente1') });

  test('sin verificar, la página explica qué se pide y el botón lleva a Stripe', async ({ page }) => {
    await page.goto('/es/account/verification');
    await expect(page.locator('h1')).toHaveText('Verificación de identidad');
    await expect(page.getByText('Identidad sin verificar')).toHaveCount(0); // the badge lives in Mi perfil
    await expect(page.getByText(/licencia de conducir, documento nacional o pasaporte/)).toBeVisible();

    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Verificar mi identidad' }).click();
    // Stripe's page can load slowly: arriving there is enough.
    await page.waitForURL(/^https:\/\/verify\.stripe\.com\//, { timeout: 60_000, waitUntil: 'commit' });
  });
});
