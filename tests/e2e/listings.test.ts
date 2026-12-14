import { expect, test, type Page } from '@playwright/test';
import { Client } from 'pg';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';
import { authFile, hasSeed, seedEmail } from './support';

// "Mis publicaciones" and the listing form (N3, part 2) with host1's saved session. The
// listings it creates are titled "E2E …" and removed at the end, with their photos.
// Layout: responsive.test.ts.
// Own prefix: review.test.ts also creates host1 listings titled "E2E …" and runs at the same time.
const PREFIX = 'E2E Listings';

async function createDraft(page: Page, kind: 'Una locación' | 'Un servicio', type: string, title: string) {
  await page.goto('/es/host/listings');
  await expect(page.locator('h1')).toHaveText('Mis publicaciones');
  await page.waitForLoadState('networkidle');
  await page.getByRole('link', { name: 'Nueva publicación' }).click();
  await expect(page.locator('h1')).toHaveText('Nueva publicación');
  await page.waitForLoadState('networkidle');
  await page.getByRole('radio', { name: new RegExp(kind) }).check();
  await page.getByLabel('Tipo').selectOption({ label: type });
  await page.getByLabel('Título').fill(title);
  await page.getByRole('button', { name: 'Crear borrador' }).click();
  // The location form loads the map: wait for the navigation, not for every tile.
  await page.waitForURL(/\/es\/host\/listings\/[0-9a-f-]{36}$/, { waitUntil: 'commit' });
  await expect(page.locator('h1')).toHaveText(title);
  // Interact only once the page is hydrated: the map exists only in the browser.
  if (kind === 'Una locación') {
    await page
      .getByRole('application', { name: 'Mapa para marcar el lugar' })
      .or(page.getByText('El mapa no está disponible en este momento'))
      .waitFor();
  } else {
    await page.waitForLoadState('networkidle');
  }
}

test.describe('Mis publicaciones', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');
  test.use({ storageState: authFile('host1') });

  test.afterAll(async () => {
    const pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    // Only host1's: responsive.test.ts has its own "E2E" draft for fundador1.
    const { rows } = await pg.query(
      `select id from public.listings
       where title_es like $1 and host_user_id = (select id from auth.users where email = $2)`,
      [`${PREFIX} %`, seedEmail('host1')],
    );
    const ids = rows.map((r) => r.id);
    for (const table of ['listing_locations', 'listing_service_zones', 'listing_feature_links', 'listing_photos', 'listing_weekly_hours', 'listing_calendar_blocks']) {
      await pg.query(`delete from public.${table} where listing_id = any($1)`, [ids]);
    }
    await pg.query('delete from public.listings where id = any($1)', [ids]);
    // Published photo variants (the originals are deleted when processed).
    const storage = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
      auth: { persistSession: false },
    }).storage.from('listing-photos');
    for (const id of ids) {
      const { data } = await storage.list(id);
      if (data?.length) await storage.remove(data.map((o) => `${id}/${o.name}`));
    }
    await pg.end();
  });

  test('una locación: borrador, precio, zona, dirección y punto; queda lo que falta', async ({ page }) => {
    test.setTimeout(120_000); // the longest flow: map, two saves and a reload
    const title = `${PREFIX} Loft ${Date.now()}`;
    await createDraft(page, 'Una locación', 'Loft o estudio', title);

    const missing = page.getByRole('complementary');
    await expect(missing.getByText('Precio por hora')).toBeVisible();

    // An invalid price comes back with its message, nothing is lost.
    await page.getByLabel('Precio por hora (USD)').fill('12.345');
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await expect(page.getByText('Escribe un monto válido, por ejemplo 150 o 150.50.')).toBeVisible();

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
    // Weekly hours (N4): Monday 09:00–17:00 copied to every day; a location starts with 1 h gap.
    await expect(missing.getByText('Horario semanal')).toBeVisible();
    await page.getByRole('button', { name: 'Añadir horario el Lunes' }).click();
    await page.getByRole('button', { name: 'Copiar a todos los días' }).click();
    await expect(page.getByLabel('Tiempo entre reservas')).toHaveValue('60');
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await expect(page.getByText('Borrador guardado.')).toBeVisible({ timeout: 30_000 });

    // After saving, the listing itself only lacks photos (the declaration is signed when sending).
    await page.reload({ waitUntil: 'commit' });
    await expect(missing.getByText('Al menos 5 fotos')).toBeVisible();
    await expect(missing.getByText('Horario semanal')).toHaveCount(0);
    await expect(page.getByText('Cerrado')).toHaveCount(0); // every day has hours
    await expect(missing.getByText('Precio por hora')).toHaveCount(0);
    await expect(missing.getByText('Dirección y lugar en el mapa')).toHaveCount(0);
    await expect(page.getByLabel('Precio por hora (USD)')).toHaveValue('150');

    await page.getByRole('link', { name: 'Volver a Mis publicaciones' }).click();
    const item = page.getByRole('listitem').filter({ hasText: title });
    await expect(item.getByText('Borrador')).toBeVisible();
  });

  test('un servicio: Todo Miami, sin dirección ni capacidad', async ({ page }) => {
    const title = `${PREFIX} Catering ${Date.now()}`;
    await createDraft(page, 'Un servicio', 'Catering', title);

    await expect(page.getByLabel('Dirección exacta')).toHaveCount(0);
    await expect(page.getByLabel('Capacidad máxima (personas)')).toHaveCount(0);
    await page.getByLabel('Descripción', { exact: true }).fill('Desayuno y almuerzo para equipos de rodaje.');
    await page.getByLabel('Precio por hora (USD)').fill('120');
    await page.getByLabel('Mínimo de horas').fill('4');
    await page.getByLabel('Trabajo en todo Miami').check();
    await page.getByRole('button', { name: 'Guardar borrador' }).click();
    await expect(page.getByText('Borrador guardado.')).toBeVisible({ timeout: 30_000 });
    await page.reload();
    const missing = page.getByRole('complementary');
    await expect(missing.getByText('Al menos 5 fotos')).toBeVisible();
    await expect(missing.getByText('Zonas donde trabajas')).toHaveCount(0);
    await expect(missing.getByText('Declaración de propiedad o autorización')).toHaveCount(0);

    await page.goto('/es/host/listings?tab=service');
    await expect(page.getByRole('listitem').filter({ hasText: title })).toBeVisible();
  });

  test('fotos: subir, portada, reordenar y eliminar', async ({ page }) => {
    test.setTimeout(120_000); // upload to Storage + sharp, twice
    const title = `${PREFIX} Fotos ${Date.now()}`;
    await createDraft(page, 'Un servicio', 'Catering', title);

    // Two camera photos with GPS in their EXIF, made on the fly (no binary files in the repo).
    const photo = (r: number) =>
      sharp({ create: { width: 1200, height: 900, channels: 3, background: { r, g: 120, b: 80 } } })
        .withExif({ IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '25/1 46/1 3054/100' } })
        .jpeg()
        .toBuffer();
    await page.getByLabel('Añadir fotos').setInputFiles([
      { name: 'uno.jpg', mimeType: 'image/jpeg', buffer: await photo(200) },
      { name: 'dos.jpg', mimeType: 'image/jpeg', buffer: await photo(40) },
    ]);
    await expect(page.getByText('dos.jpg lista.')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByText('2 de 20')).toBeVisible();
    const photos = page.getByRole('img', { name: new RegExp(`^${title}, foto`) });
    await expect(photos).toHaveCount(2);
    await expect(page.getByText('Portada', { exact: true })).toBeVisible();

    // The published photo carries no EXIF (GPS included).
    const src = await photos.first().getAttribute('src');
    const published = Buffer.from(await (await page.request.get(src!)).body());
    expect((await sharp(published).metadata()).exif).toBeUndefined();

    // Move the second photo first, then delete one.
    const secondSrc = await photos.nth(1).getAttribute('src');
    await page.getByRole('button', { name: 'Mover la foto 2 antes' }).click();
    await expect(photos.first()).toHaveAttribute('src', secondSrc!);
    await page.getByRole('button', { name: 'Eliminar la foto 2' }).click();
    await expect(photos).toHaveCount(1); // optimistic: the screen updates before the server answers
    // The buttons are disabled while the action runs; enabled again = the server confirmed.
    await expect(page.getByRole('button', { name: 'Eliminar la foto 1' })).toBeEnabled({ timeout: 30_000 });
    await page.reload();
    await expect(page.getByText('1 de 20')).toBeVisible();
    await expect(page.getByRole('complementary').getByText('Al menos 5 fotos')).toBeVisible();
  });
});
