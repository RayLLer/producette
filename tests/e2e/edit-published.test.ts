import { expect, test } from '@playwright/test';
import { Client } from 'pg';
import { authFile, hasSeed, seedEmail } from './support';

// Editing a published listing (N3, part 4b), end to end: host1 changes the price (live at once)
// and the title (waits for review), sends the change, admin1 approves it in the panel and the
// new title goes live. The listing is built directly in the database and removed at the end,
// with the notifications and emails it created. Panel decisions stay in audit_log.
test.describe.configure({ mode: 'serial' });

const stamp = Date.now();
const TITLE = `E2E Edición ${stamp}`;
const NEW_TITLE = `E2E Edición aprobada ${stamp}`;
let listingId = '';
let hostId = '';
const startedAt = new Date();

async function pg() {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  return c;
}

test.beforeAll(async () => {
  if (!hasSeed || !process.env.DATABASE_URL) return;
  const c = await pg();
  hostId = (await c.query('select id from auth.users where email = $1', [seedEmail('host1')])).rows[0].id;
  const { rows } = await c.query(
    `insert into public.listings (host_user_id, kind, type_key, status, primary_locale, title_es, description_es,
       hourly_price_cents, min_hours, capacity, zone_key, approx_lat, approx_lng, published_at, submitted_at)
     values ($1, 'location', 'loft-o-estudio', 'published', 'es', $2, 'Loft publicado para la prueba.', 15000, 3, 20,
       'wynwood', 25.801, -80.2, now(), now())
     returning id`,
    [hostId, TITLE],
  );
  listingId = rows[0].id;
  await c.query(`insert into public.listing_locations (listing_id, address, lat, lng) values ($1, '250 NW 23rd St, Miami', 25.8005, -80.1994)`, [listingId]);
  for (let i = 0; i < 5; i++) {
    await c.query('insert into public.listing_photos (id, listing_id, position, width, height) values (gen_random_uuid(), $1, $2, 1600, 1200)', [listingId, i]);
  }
  await c.end();
});

test.afterAll(async () => {
  if (!listingId) return;
  const c = await pg();
  for (const table of ['listing_revisions', 'listing_photos', 'listing_locations', 'listing_feature_links', 'listing_service_zones', 'listing_weekly_hours', 'listing_calendar_blocks']) {
    await c.query(`delete from public.${table} where listing_id = $1`, [listingId]);
  }
  await c.query('delete from public.listings where id = $1', [listingId]);
  const notes = await c.query(
    `select id from public.notifications where user_id = $1 and kind like 'listing-changes-%' and created_at >= $2`,
    [hostId, startedAt],
  );
  const ids = notes.rows.map((r) => r.id);
  await c.query('delete from public.email_outbox where dedupe_key = any($1)', [ids.map((n) => `notification/${n}`)]);
  await c.query('delete from public.notifications where id = any($1)', [ids]);
  await c.end();
});

test.describe('editar una publicación publicada', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');

  test.describe('host1 edita', () => {
    test.use({ storageState: authFile('host1') });
    test('el precio se publica al momento; el título queda pendiente y se envía', async ({ page }) => {
      test.setTimeout(120_000);
      await page.goto(`/es/host/listings/${listingId}`);
      await expect(page.getByText(/Esta publicación está publicada\./)).toBeVisible();
      await page
        .getByRole('application', { name: 'Mapa para marcar el lugar' })
        .or(page.getByText('El mapa no está disponible en este momento'))
        .waitFor();

      await page.getByLabel('Precio por hora (USD)').fill('175');
      await page.getByRole('button', { name: 'Guardar cambios' }).click();
      await expect(page.getByText('Guardado y publicado.')).toBeVisible({ timeout: 30_000 });

      await page.getByLabel('Título', { exact: true }).fill(NEW_TITLE);
      await page.getByRole('button', { name: 'Guardar cambios' }).click();
      await expect(page.getByText(/^Guardado\. Lo que pasa por revisión queda pendiente/)).toBeVisible({ timeout: 30_000 });

      await page.reload({ waitUntil: 'commit' });
      const aside = page.getByRole('complementary');
      await expect(aside.getByRole('heading', { name: 'Cambios pendientes' })).toBeVisible();
      await expect(aside.getByText('Título o descripción')).toBeVisible();
      await expect(page.locator('h1')).toHaveText(TITLE); // the approved title is still the live one
      await page.waitForLoadState('networkidle');
      await aside.getByRole('button', { name: 'Enviar cambios a revisión' }).click();
      await expect(aside.getByRole('heading', { name: 'Cambios en revisión' })).toBeVisible({ timeout: 30_000 });
    });
  });

  test.describe('admin1 aprueba', () => {
    test.use({ storageState: authFile('admin1') });
    test('ve antes y después, y aprueba con motivo', async ({ page }) => {
      await page.goto('/admin/review');
      await page.getByRole('region', { name: /Cambios en publicaciones publicadas/ }).getByRole('link', { name: new RegExp(TITLE) }).click();
      await expect(page.getByText('Cambio propuesto')).toBeVisible();
      await expect(page.getByText(NEW_TITLE)).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.getByLabel('Motivo').fill('Prueba e2e: cambios correctos');
      await page.getByRole('button', { name: 'Aprobar y publicar' }).click();
      await expect(page.getByText('Cambios aprobados: ya se ven en la publicación.')).toBeVisible({ timeout: 30_000 });
    });
  });

  test.describe('host1 ve el cambio publicado', () => {
    test.use({ storageState: authFile('host1') });
    test('el título nuevo está publicado y no quedan cambios pendientes', async ({ page }) => {
      await page.goto(`/es/host/listings/${listingId}`);
      await expect(page.locator('h1')).toHaveText(NEW_TITLE);
      await expect(page.getByRole('complementary').getByRole('heading', { name: 'Cambios pendientes' })).toHaveCount(0);
      await expect(page.getByLabel('Precio por hora (USD)')).toHaveValue('175');
    });
  });
});
