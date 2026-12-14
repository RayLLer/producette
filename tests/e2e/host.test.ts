import { expect, test } from '@playwright/test';
import { authFile, hasSeed } from './support';

// Host panel (N2). Does not click "Configurar cobros": that would create a real Stripe sandbox
// account for the seed user. Layout and the phone menu: responsive.test.ts.
test.describe('Panel del Host', () => {
  test.skip(!hasSeed, 'sin usuarios del seed');

  test.describe('host1', () => {
    test.use({ storageState: authFile('host1') });
    test('cambiar a Modo Host lleva al panel con sus pasos y volver lleva a Mi cuenta', async ({ page }) => {
      await page.goto('/es/pricing');
      await page.waitForLoadState('networkidle');
      await page.getByRole('group', { name: 'Cambiar de modo' }).getByRole('button', { name: 'Host' }).click();
      await expect(page).toHaveURL(/\/es\/host$/);
      await expect(page.locator('h1')).toHaveText('Panel del Host');
      const steps = page.getByRole('list', { name: 'Pasos para empezar' });
      await expect(steps.getByRole('heading', { name: 'Verifica tu identidad' })).toBeVisible();
      await expect(steps.getByRole('heading', { name: 'Configura tus cobros' })).toBeVisible();
      await expect(steps.getByRole('heading', { name: 'Publica tu espacio o servicio' })).toBeVisible();

      await page.waitForLoadState('networkidle');
      await page.getByRole('button', { name: 'Menú de cuenta' }).click();
      await expect(page.getByRole('menuitem', { name: 'Panel del Host' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Mis publicaciones' })).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Mi perfil' })).toBeVisible();
      await page.getByRole('menuitem', { name: 'Cambiar a Modo Cliente' }).click();
      await expect(page).toHaveURL(/\/es\/account$/);
    });

    test('Mi perfil de Host: el nombre es el de la cuenta y la presentación se guarda', async ({ page }) => {
      const bio = `Presentación e2e ${Date.now()}`;
      await page.goto('/es/host/profile');
      await expect(page.locator('h1')).toHaveText('Mi perfil de Host');
      await expect(page.getByText('Host U.', { exact: true })).toBeVisible();
      await page.waitForLoadState('networkidle');
      const field = page.getByLabel('Sobre ti como Host');
      await field.fill(bio);
      await page.getByRole('button', { name: 'Guardar cambios' }).click();
      await expect(page.getByText('Cambios guardados.')).toBeVisible();
      await page.reload();
      await expect(field).toHaveValue(bio);
      // Leave it as the seed had it.
      await page.waitForLoadState('networkidle');
      await field.fill('');
      await page.getByRole('button', { name: 'Guardar cambios' }).click();
      await expect(page.getByText('Cambios guardados.')).toBeVisible();
    });
  });

  test.describe('cliente1', () => {
    test.use({ storageState: authFile('cliente1') });
    test('sin perfil Host, /host lleva a Publica tu espacio', async ({ page }) => {
      await page.goto('/en/host');
      await expect(page).toHaveURL(/\/en\/become-a-host$/);
      await expect(page.getByRole('button', { name: 'Become a Host' })).toBeEnabled();
    });
  });
});
