import { expect, test, type Page } from '@playwright/test';
import { Client } from 'pg';

try {
  process.loadEnvFile('.env.local');
} catch {
  // env provided externally
}

// "Mis publicaciones" and the listing form (N3, part 2). host1 on desktop, fundador1 on the
// phone, so the projects never share a session. The listings it creates are titled "E2E …"
// and removed at the end.
const PREFIX = 'E2E';

async function login(page: Page, user: string) {
  const [local, domain] = process.env.SEED_EMAIL!.split('@');
  await page.goto('/es/login');
  await page.waitForLoadState('networkidle');
  await page.locator('#email').fill(`${local}+${user}@${domain}`);
  await page.locator('#password').fill(process.env.SEED_PASSWORD!);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 60_000 });
}

async function createDraft(page: Page, kind: 'Una locación' | 'Un servicio', type: string, title: string) {
  await page.goto('/es/host/listings');
  await expect(page.locator('h1')).toHaveText('Mis publicaciones', { timeout: 60_000 });
  await page.waitForLoadState('networkidle');
  await page.getByRole('link', { name: 'Nueva publicación' }).click();
  await expect(page.locator('h1')).toHaveText('Nueva publicación', { timeout: 60_000 });
  await page.waitForLoadState('networkidle');
  await page.getByRole('radio', { name: new RegExp(kind) }).check();
  await page.getByLabel('Tipo').selectOption({ label: type });
  await page.getByLabel('Título').fill(title);
  await page.getByRole('button', { name: 'Crear borrador' }).click();
  // The location form loads the map: wait for the navigation, not for every tile.
  await page.waitForURL(/\/es\/host\/listings\/[0-9a-f-]{36}$/, { timeout: 60_000, waitUntil: 'commit' });
  await expect(page.locator('h1')).toHaveText(title, { timeout: 60_000 });
  // Interact only once the page is hydrated: the map exists only in the browser.
  if (kind === 'Una locación') {
    await page
      .getByRole('application', { name: 'Mapa para marcar el lugar' })
      .or(page.getByText('El mapa no está disponible en este momento'))
      .waitFor({ timeout: 60_000 });
  } else {
    await page.waitForLoadState('networkidle');
  }
}

test.describe('Mis publicaciones', () => {
  test.skip(!process.env.SEED_EMAIL || !process.env.SEED_PASSWORD || !process.env.DATABASE_URL, 'sin usuarios del seed');

  test.afterAll(async () => {
    const pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    const { rows } = await pg.query(`select id from public.listings where title_es like $1`, [`${PREFIX} %`]);
    const ids = rows.map((r) => r.id);
    for (const table of ['listing_locations', 'listing_service_zones', 'listing_feature_links']) {
      await pg.query(`delete from public.${table} where listing_id = any($1)`, [ids]);
    }
    await pg.query('delete from public.listings where id = any($1)', [ids]);
    await pg.end();
  });

  test('una locación: borrador, precio, zona, dirección y punto; queda lo que falta', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const phone = testInfo.project.name === 'telefono';
    await login(page, phone ? 'fundador1' : 'host1');
    const title = `${PREFIX} Loft ${testInfo.project.name} ${Date.now()}`;
    await createDraft(page, 'Una locación', 'Loft o estudio', title);

    const missing = page.getByRole('complementary');
    await expect(missing.getByText('Precio por hora')).toBeVisible();

    // An invalid price comes back with its message, nothing is lost.
    await page.getByLabel('Precio por hora (USD)').fill('12.345');
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await expect(page.getByText('Escribe un monto válido, por ejemplo 150 o 150.50.')).toBeVisible({ timeout: 60_000 });

    await page.getByLabel('Descripción', { exact: true }).fill('Loft industrial con ventanales al este.');
    await page.getByLabel('Precio por hora (USD)').fill('150');
    await page.getByLabel('Mínimo de horas').fill('3');
    await page.getByLabel('Capacidad máxima (personas)').fill('40');
    await page.getByLabel('Wi-Fi').check();
    await page.getByLabel('Zona', { exact: true }).selectOption({ label: 'Wynwood' });
    await page.getByLabel('Dirección exacta').fill('250 NW 23rd St, Miami, FL 33127');
    await page.getByText('Escribir las coordenadas').click();
    await page.getByLabel('Latitud').fill('25.8005');
    await page.getByLabel('Longitud').fill('-80.1994');
    await expect(page.getByText('Lugar marcado.')).toBeVisible();
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await expect(page.getByText('Borrador guardado.')).toBeVisible({ timeout: 60_000 });

    // After saving, only photos and the declaration (later parts of N3) are missing.
    await page.reload({ waitUntil: 'commit' });
    await expect(missing.getByText('Al menos 5 fotos')).toBeVisible({ timeout: 60_000 });
    await expect(missing.getByText('Declaración de propiedad o autorización')).toBeVisible();
    await expect(missing.getByText('Precio por hora')).toHaveCount(0);
    await expect(missing.getByText('Dirección y lugar en el mapa')).toHaveCount(0);
    await expect(page.getByLabel('Precio por hora (USD)')).toHaveValue('150');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);

    await page.getByRole('link', { name: 'Volver a Mis publicaciones' }).click();
    const item = page.getByRole('listitem').filter({ hasText: title });
    await expect(item.getByText('Borrador')).toBeVisible({ timeout: 60_000 });
  });

  test('un servicio: Todo Miami, sin dirección ni capacidad', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await login(page, testInfo.project.name === 'telefono' ? 'fundador1' : 'host1');
    const title = `${PREFIX} Catering ${testInfo.project.name} ${Date.now()}`;
    await createDraft(page, 'Un servicio', 'Catering', title);

    await expect(page.getByLabel('Dirección exacta')).toHaveCount(0);
    await expect(page.getByLabel('Capacidad máxima (personas)')).toHaveCount(0);
    await page.getByLabel('Descripción', { exact: true }).fill('Desayuno y almuerzo para equipos de rodaje.');
    await page.getByLabel('Precio por hora (USD)').fill('120');
    await page.getByLabel('Mínimo de horas').fill('4');
    await page.getByLabel('Trabajo en todo Miami').check();
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await expect(page.getByText('Borrador guardado.')).toBeVisible({ timeout: 60_000 });
    await page.reload();
    const missing = page.getByRole('complementary');
    await expect(missing.getByText('Al menos 5 fotos')).toBeVisible({ timeout: 60_000 });
    await expect(missing.getByText('Zonas donde trabajas')).toHaveCount(0);
    await expect(missing.getByText('Declaración de propiedad o autorización')).toHaveCount(0);

    await page.goto('/es/host/listings?tab=service');
    await expect(page.getByRole('listitem').filter({ hasText: title })).toBeVisible({ timeout: 60_000 });
  });
});
