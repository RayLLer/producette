import { expect, test, type Page } from '@playwright/test';

try {
  process.loadEnvFile('.env.local');
} catch {
  // env provided externally
}

// Seed test users already accepted the legal versions (npm run seed), so they skip the
// onboarding. One user per Playwright project, so parallel runs never share a session.
async function logIn(page: Page, user: string) {
  const [local, domain] = process.env.SEED_EMAIL!.split('@');
  await page.goto('/es/login');
  await page.waitForLoadState('networkidle');
  await page.locator('#email').fill(`${local}+${user}@${domain}`);
  await page.locator('#password').fill(process.env.SEED_PASSWORD!);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 60_000 });
}

test.describe('Mi cuenta y Mi perfil', () => {
  // Same seed user per project: run one after the other.
  test.describe.configure({ mode: 'serial' });
  test.skip(!process.env.SEED_EMAIL || !process.env.SEED_PASSWORD, 'sin usuarios del seed');

  test('sin sesión, Mi cuenta manda al login', async ({ page }) => {
    // The redirect can abort the first navigation while dev compiles the page.
    await page.goto('/es/account').catch(() => {});
    await expect(page).toHaveURL(/\/es\/login/, { timeout: 45_000 });
  });

  test('editar presentación e idioma, y volver a dejarlo como estaba', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await logIn(page, testInfo.project.name === 'telefono' ? 'cliente2' : 'cliente1');

    // Known starting point: no bio, Spanish (a previous failed run may have left changes).
    await page.goto('/es/account/profile');
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Sobre ti').fill('');
    await page.getByRole('radio', { name: 'Español', exact: true }).check();
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Cambios guardados.')).toBeVisible({ timeout: 45_000 });

    await page.goto('/es/account');
    await expect(page.locator('h1')).toHaveText(/^Hola, Cliente$/);
    await expect(page.getByText('Completa tu perfil')).toBeVisible();

    await page.goto('/es/account/profile');
    await page.waitForLoadState('networkidle');
    const bio = 'Productora en Miami. Busco locaciones para videoclips.';
    await page.getByLabel('Sobre ti').fill(bio);
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Cambios guardados.')).toBeVisible({ timeout: 45_000 });

    // Changing the language switches the interface and keeps the profile.
    await page.getByRole('radio', { name: 'English', exact: true }).check();
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page).toHaveURL(/\/en\/account\/profile\?saved=1$/, { timeout: 45_000 });
    await expect(page.getByText('Changes saved.')).toBeVisible();
    await expect(page.getByLabel('About you')).toHaveValue(bio);
    await expect(page.getByRole('radio', { name: 'English', exact: true })).toBeChecked();

    // Back to the original state: no bio, Spanish.
    await page.waitForLoadState('networkidle');
    await page.getByLabel('About you').fill('');
    await page.getByRole('radio', { name: 'Español', exact: true }).check();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page).toHaveURL(/\/es\/account\/profile\?saved=1$/, { timeout: 45_000 });
    await expect(page.getByLabel('Sobre ti')).toHaveValue('');
  });

  test('el nombre vacío no se guarda', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await logIn(page, testInfo.project.name === 'telefono' ? 'cliente2' : 'cliente1');
    await page.goto('/es/account/profile');
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Nombre visible').fill('   ');
    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Escribe un nombre de 1 a 60 caracteres.')).toBeVisible({ timeout: 45_000 });
  });
});
