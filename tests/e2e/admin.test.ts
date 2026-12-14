import { expect, test } from '@playwright/test';
import { authFile, hasSeed } from './support';

// Admin panel (/admin, Spanish only): access, the read-only catalog for soporte1, and editing
// with the seed test admin admin1 (dev and staging only). Edits here are no-ops (same values)
// or rejected, so the catalog never changes; each saved edit leaves its audit_log row, as any
// admin action does. Layout (finanzas1 and admin1 on a phone): responsive.test.ts.
test('sin sesión, /admin lleva al login', async ({ page }) => {
  await page.goto('/admin/catalog');
  await expect(page).toHaveURL(/\/es\/login\?next=%2Fadmin%2Fcatalog$/);
});

test.describe('panel de administración', () => {
  test.skip(!hasSeed, 'sin usuarios del seed');

  test.describe('cliente1', () => {
    test.use({ storageState: authFile('cliente1') });
    test('un Cliente no entra al panel', async ({ page }) => {
      await page.goto('/admin/catalog');
      await expect(page.locator('h1')).toHaveText('No tienes acceso al panel');
      await expect(page.getByText('Tipos de locación')).toHaveCount(0);
    });
  });

  test.describe('soporte1', () => {
    test.use({ storageState: authFile('soporte1') });
    test('soporte ve el catálogo sin poder editarlo', async ({ page }) => {
      await page.goto('/admin');
      await expect(page.locator('h1')).toHaveText('Panel de administración');
      await expect(page.getByText('Soporte', { exact: true }).first()).toBeVisible();

      await page.getByRole('navigation', { name: 'Secciones del panel' }).getByRole('link', { name: 'Catálogo' }).click();
      await expect(page.locator('h1')).toHaveText('Catálogo de publicaciones');
      for (const title of ['Tipos de locación', 'Tipos de servicio', 'Servicios incluidos', 'Equipo incluido', 'Zonas']) {
        await expect(page.getByRole('heading', { name: title })).toBeVisible();
      }
      await expect(page.getByText('Rooftop o terraza', { exact: true })).toBeVisible();
      await expect(page.getByText('Solo el rol admin puede cambiar el catálogo.')).toBeVisible();
      await expect(page.getByText('Editar', { exact: true })).toHaveCount(0);
    });
  });

  test.describe('admin1', () => {
    test.use({ storageState: authFile('admin1') });
    test('el admin edita el catálogo con motivo y no duplica nombres', async ({ page }) => {
      await page.goto('/admin/catalog');
      await expect(page.locator('h1')).toHaveText('Catálogo de publicaciones');
      await expect(page.getByText('Solo el rol admin puede cambiar el catálogo.')).toHaveCount(0);
      await page.waitForLoadState('networkidle');

      // Edit "Otro" (locations) without changing anything: the reason is required.
      const row = page.getByRole('listitem').filter({ hasText: 'Clave: otra-locacion' });
      await expect(row.getByText('Página de la categoría: /es/miami/otras-locaciones · /en/miami/other-locations')).toBeVisible();
      await row.getByText('Editar', { exact: true }).click();
      // Types also edit the title and intro of their category page.
      await expect(row.getByLabel('Título en inglés')).toHaveValue('Other locations in Miami');
      await row.getByRole('button', { name: 'Guardar' }).click();
      await expect(row.getByText('Escribe el motivo.')).toBeVisible();
      await row.getByLabel('Motivo del cambio').fill('Prueba e2e del panel (sin cambios)');
      await row.getByRole('button', { name: 'Guardar' }).click();
      await expect(row.getByText('Guardado.')).toBeVisible();

      // Adding a name that already exists does not create a second item.
      const add = page.locator('details').filter({ hasText: 'Añadir: tipos de locación' });
      await add.getByText('Añadir: tipos de locación').click();
      await add.getByLabel('Nombre en español').fill('Oficina');
      await add.getByLabel('Nombre en inglés').fill('Office');
      await add.getByLabel('Motivo del cambio').fill('Prueba e2e del panel');
      await add.getByRole('button', { name: 'Añadir' }).click();
      await expect(add.getByText('Ya existe un elemento con ese nombre (clave oficina).')).toBeVisible();
    });
  });
});
