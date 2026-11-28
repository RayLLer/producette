import { expect, test } from '@playwright/test';

test.describe('onboarding y páginas legales', () => {
  test('sin sesión, el onboarding manda al login y conserva el destino', async ({ page }) => {
    await page.goto('/es/onboarding');
    await expect(page).toHaveURL(/\/es\/login\?next=%2Fes%2Fonboarding/);
  });

  for (const locale of ['es', 'en'] as const) {
    for (const doc of ['terms', 'privacy'] as const) {
      test(`/${locale}/legal/${doc} se muestra como provisional, sin indexar y sin desplazamiento lateral`, async ({
        page,
      }) => {
        await page.goto(`/${locale}/legal/${doc}`);
        await expect(page.locator('h1')).toBeVisible();
        await expect(page.getByText(locale === 'es' ? 'Documento en preparación' : 'Document in preparation')).toBeVisible();
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        expect(overflow).toBe(false);
      });
    }
  }

  test('un documento desconocido da 404', async ({ page }) => {
    const res = await page.goto('/es/legal/cookies');
    expect(res?.status()).toBe(404);
  });

  test('login y registro ofrecen Google', async ({ page }) => {
    for (const [path, label] of [
      ['/es/login', 'Continuar con Google'],
      ['/en/sign-up', 'Continue with Google'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('button', { name: label })).toBeVisible();
    }
  });
});
