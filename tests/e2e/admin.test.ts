import { expect, test, type Page } from '@playwright/test';

try {
  process.loadEnvFile('.env.local');
} catch {
  // env provided externally
}

// Admin panel (/admin, Spanish only). The seed has no test admin with a known password (the
// admin is a real person), so this checks access and the read-only catalog with soporte1
// (desktop) and finanzas1 (phone). Writes are covered by tests/rls/catalog.rls.test.ts.
async function login(page: Page, user: string, next = '') {
  const [local, domain] = process.env.SEED_EMAIL!.split('@');
  await page.goto(`/es/login${next}`);
  await page.waitForLoadState('networkidle');
  await page.locator('#email').fill(`${local}+${user}@${domain}`);
  await page.locator('#password').fill(process.env.SEED_PASSWORD!);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 60_000 });
}

test.describe('panel de administración', () => {
  test.skip(!process.env.SEED_EMAIL || !process.env.SEED_PASSWORD, 'sin usuarios del seed');

  test('sin sesión, /admin lleva al login', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/admin/catalog');
    await expect(page).toHaveURL(/\/es\/login\?next=%2Fadmin%2Fcatalog$/, { timeout: 60_000 });
  });

  test('un Cliente no entra al panel', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    await login(page, testInfo.project.name === 'telefono' ? 'cliente2' : 'cliente1');
    await page.goto('/admin/catalog');
    await expect(page.locator('h1')).toHaveText('No tienes acceso al panel', { timeout: 60_000 });
    await expect(page.getByText('Tipos de locación')).toHaveCount(0);
  });

  test('soporte y finanzas ven el catálogo sin poder editarlo', async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    const phone = testInfo.project.name === 'telefono';
    await login(page, phone ? 'finanzas1' : 'soporte1', '?next=%2Fadmin');
    await expect(page).toHaveURL(/\/admin$/, { timeout: 60_000 });
    await expect(page.locator('h1')).toHaveText('Panel de administración');
    await expect(page.getByText(phone ? 'Finanzas' : 'Soporte', { exact: true }).first()).toBeVisible();

    await page.getByRole('navigation', { name: 'Secciones del panel' }).getByRole('link', { name: 'Catálogo' }).click();
    await expect(page.locator('h1')).toHaveText('Catálogo de publicaciones', { timeout: 60_000 });
    for (const title of ['Tipos de locación', 'Tipos de servicio', 'Servicios incluidos', 'Equipo incluido', 'Zonas']) {
      await expect(page.getByRole('heading', { name: title })).toBeVisible();
    }
    await expect(page.getByText('Rooftop o terraza', { exact: true })).toBeVisible();
    await expect(page.getByText('Solo el rol admin puede cambiar el catálogo.')).toBeVisible();
    await expect(page.getByText('Editar', { exact: true })).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });
});
