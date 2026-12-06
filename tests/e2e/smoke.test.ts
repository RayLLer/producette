import { expect, test } from '@playwright/test';
import { authFile, hasSeed } from './support';

// Smoke: what every PR runs (scripts/e2e.mjs), whatever it touches. A few seconds against the
// compiled app: the public site in both languages, and each kind of account lands where it
// should with the bar working. Details live in the spec of each screen.
test.describe('smoke: sin sesión', () => {
  test('/es y /en cargan con su idioma', async ({ page }) => {
    for (const [locale, lang] of [['es', 'es'], ['en', 'en']] as const) {
      await page.goto(`/${locale}`);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.locator('footer')).toBeVisible();
    }
  });

  test('el cambio de idioma conserva la página', async ({ page }) => {
    await page.goto('/es/pricing');
    await page.waitForLoadState('networkidle');
    await page.getByRole('link', { name: 'Idioma: English' }).click();
    await expect(page).toHaveURL(/\/en\/pricing$/);
  });

  test('el login se muestra', async ({ page }) => {
    await page.goto('/es/login');
    await expect(page.locator('h1')).toHaveText('Entrar');
  });
});

test.describe('smoke: con sesión', () => {
  test.skip(!hasSeed, 'sin usuarios del seed');

  test.describe('cliente', () => {
    test.use({ storageState: authFile('cliente1') });
    test('Mi cuenta y la campana', async ({ page }) => {
      await page.goto('/es/account');
      await expect(page.locator('h1')).toHaveText(/^Hola, /);
      await expect(page.getByRole('link', { name: /^Notificaciones/ })).toBeVisible();
    });
  });

  test.describe('host', () => {
    test.use({ storageState: authFile('host1') });
    test('Panel del Host', async ({ page }) => {
      await page.goto('/es/host');
      await expect(page.locator('h1')).toHaveText('Panel del Host');
    });
  });

  test.describe('panel', () => {
    test.use({ storageState: authFile('soporte1') });
    test('Panel de administración', async ({ page }) => {
      await page.goto('/admin');
      await expect(page.locator('h1')).toHaveText('Panel de administración');
    });
  });
});
