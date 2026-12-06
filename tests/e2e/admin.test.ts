import { expect, test, type Page } from '@playwright/test';

try {
  process.loadEnvFile('.env.local');
} catch {
  // env provided externally
}

// Admin panel (/admin, Spanish only). Access, the read-only catalog with soporte1 (desktop) and
// finanzas1 (phone), and editing with the seed test admin admin1 (dev and staging only).
// Edits here are no-ops (same values) or rejected, so the catalog never changes; each saved
// edit leaves its audit_log row, as any admin action does.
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

  test('el admin edita el catálogo con motivo y no duplica nombres', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await login(page, 'admin1', '?next=%2Fadmin%2Fcatalog');
    await expect(page.locator('h1')).toHaveText('Catálogo de publicaciones', { timeout: 60_000 });
    await expect(page.getByText('Solo el rol admin puede cambiar el catálogo.')).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
    if (testInfo.project.name === 'telefono') {
      await expect(page.getByText('Editar', { exact: true }).first()).toBeVisible();
      return; // one project edits, so the two never touch the same item at once
    }

    // Edit "Otro" (locations) without changing anything: the reason is required.
    const row = page.getByRole('listitem').filter({ hasText: 'Clave: otra-locacion' });
    await row.getByText('Editar', { exact: true }).click();
    await row.getByRole('button', { name: 'Guardar' }).click();
    await expect(row.getByText('Escribe el motivo.')).toBeVisible({ timeout: 30_000 });
    await row.getByLabel('Motivo del cambio').fill('Prueba e2e del panel (sin cambios)');
    await row.getByRole('button', { name: 'Guardar' }).click();
    await expect(row.getByText('Guardado.')).toBeVisible({ timeout: 30_000 });

    // Adding a name that already exists does not create a second item.
    const add = page.locator('details').filter({ hasText: 'Añadir: tipos de locación' });
    await add.getByText('Añadir: tipos de locación').click();
    await add.getByLabel('Nombre en español').fill('Oficina');
    await add.getByLabel('Nombre en inglés').fill('Office');
    await add.getByLabel('Motivo del cambio').fill('Prueba e2e del panel');
    await add.getByRole('button', { name: 'Añadir' }).click();
    await expect(add.getByText('Ya existe un elemento con ese nombre (clave oficina).')).toBeVisible({ timeout: 30_000 });
  });
});
