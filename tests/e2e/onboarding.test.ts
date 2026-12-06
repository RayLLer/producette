import { expect, test } from '@playwright/test';

// Onboarding and the provisional legal pages (N1). Layout: responsive.test.ts.
test.describe('onboarding y páginas legales', () => {
  test('sin sesión, el onboarding manda al login y conserva el destino', async ({ page }) => {
    await page.goto('/es/onboarding');
    await expect(page).toHaveURL(/\/es\/login\?next=%2Fes%2Fonboarding/);
  });

  for (const locale of ['es', 'en'] as const) {
    for (const doc of ['terms', 'privacy'] as const) {
      test(`/${locale}/legal/${doc} se muestra como provisional y sin indexar`, async ({ page }) => {
        await page.goto(`/${locale}/legal/${doc}`);
        await expect(page.locator('h1')).toBeVisible();
        await expect(page.getByText(locale === 'es' ? 'Documento en preparación' : 'Document in preparation')).toBeVisible();
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
      });
    }
  }

  test('un documento desconocido da 404', async ({ page }) => {
    const res = await page.goto('/es/legal/cookies');
    expect(res?.status()).toBe(404);
  });
});
