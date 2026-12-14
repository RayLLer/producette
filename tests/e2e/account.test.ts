import { expect, test } from '@playwright/test';
import { authFile, hasSeed } from './support';

// Mi cuenta and Mi perfil (N1). cliente1's saved session; the tests change the same profile,
// so they run one after the other and leave it as it was. Layout: responsive.test.ts.
test('sin sesión, Mi cuenta manda al login', async ({ page }) => {
  await page.goto('/es/account');
  await expect(page).toHaveURL(/\/es\/login/);
});

test.describe('Mi cuenta y Mi perfil', () => {
  test.describe.configure({ mode: 'serial' });
  test.skip(!hasSeed, 'sin usuarios del seed');
  test.use({ storageState: authFile('cliente1') });

  test('editar presentación e idioma, y volver a dejarlo como estaba', async ({ page }) => {
    // Known starting point: no bio, Spanish (a previous failed run may have left changes).
    await page.goto('/es/account/profile');
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Sobre ti').fill('');
    await page.getByRole('radio', { name: 'Español', exact: true }).check();
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Cambios guardados.')).toBeVisible({ timeout: 30_000 }); // slow under the full suite

    await page.goto('/es/account');
    await expect(page.locator('h1')).toHaveText(/^Hola, Cliente$/);
    await expect(page.getByText('Completa tu perfil')).toBeVisible();

    await page.goto('/es/account/profile');
    await page.waitForLoadState('networkidle');
    const bio = 'Productora en Miami. Busco locaciones para videoclips.';
    await page.getByLabel('Sobre ti').fill(bio);
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Cambios guardados.')).toBeVisible({ timeout: 30_000 }); // slow under the full suite

    // Changing the language switches the interface and keeps the profile.
    await page.getByRole('radio', { name: 'English', exact: true }).check();
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page).toHaveURL(/\/en\/account\/profile\?saved=1$/);
    await expect(page.getByText('Changes saved.')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByLabel('About you')).toHaveValue(bio);
    await expect(page.getByRole('radio', { name: 'English', exact: true })).toBeChecked();

    // Back to the original state: no bio, Spanish.
    await page.waitForLoadState('networkidle');
    await page.getByLabel('About you').fill('');
    await page.getByRole('radio', { name: 'Español', exact: true }).check();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page).toHaveURL(/\/es\/account\/profile\?saved=1$/);
    await expect(page.getByLabel('Sobre ti')).toHaveValue('');
  });

  test('el nombre vacío no se guarda', async ({ page }) => {
    await page.goto('/es/account/profile');
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Nombre visible').fill('   ');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Escribe un nombre de 1 a 60 caracteres.')).toBeVisible();
  });
});
