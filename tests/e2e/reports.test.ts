import { expect, test } from '@playwright/test';
import { Client } from 'pg';
import { authFile, hasSeed, seedEmail } from './support';

// "No coincide con las fotos" (N5 3c), end to end: cliente1 reports a published listing of
// host1, soporte1 pauses it in the panel, host1 reads the reason, can't resume it with the usual
// button and sends it to review; cliente1 gets a bell notice without the outcome. The listing is
// built directly in the database. Everything is removed at the end except the audit_log rows,
// as any panel action.
test.describe.configure({ mode: 'serial' });

const stamp = Date.now();
const TITLE = `E2E Reporte ${stamp}`;
const REASON = 'Las fotos muestran una piscina que no existe';
let listingId = '';
let hostId = '';
let clientId = '';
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
  clientId = (await c.query('select id from auth.users where email = $1', [seedEmail('cliente1')])).rows[0].id;
  const { rows } = await c.query(
    `insert into public.listings (host_user_id, kind, type_key, status, primary_locale, title_es, description_es, hourly_price_cents,
       min_hours, capacity, zone_key, approx_lat, approx_lng, published_at)
     values ($1, 'location', 'loft-o-estudio', 'published', 'es', $2, 'Loft para la prueba de reportes.', 15000, 3, 20, 'wynwood', 25.801, -80.2, now())
     returning id`,
    [hostId, TITLE],
  );
  listingId = rows[0].id;
  await c.query(`insert into public.listing_locations (listing_id, address, lat, lng) values ($1, '250 NW 23rd St, Miami', 25.8005, -80.1994)`, [listingId]);
  for (let i = 0; i < 5; i++) {
    await c.query('insert into public.listing_photos (id, listing_id, position, width, height) values (gen_random_uuid(), $1, $2, 1600, 1200)', [listingId, i]);
  }
  for (let weekday = 1; weekday <= 5; weekday++) {
    await c.query('insert into public.listing_weekly_hours (listing_id, weekday, start_minute, duration_minutes) values ($1, $2, 540, 480)', [listingId, weekday]);
  }
  await c.end();
});

test.afterAll(async () => {
  if (!listingId) return;
  const c = await pg();
  await c.query('delete from public.listing_reports where listing_id = $1', [listingId]);
  for (const table of ['listing_revisions', 'listing_photos', 'listing_locations', 'listing_weekly_hours', 'listing_calendar_blocks', 'listing_rankings']) {
    await c.query(`delete from public.${table} where listing_id = $1`, [listingId]);
  }
  await c.query('delete from public.listings where id = $1', [listingId]);
  const notes = await c.query(
    `select id from public.notifications where user_id = any($1) and kind in ('listing-paused-by-panel', 'listing-report-reviewed') and created_at >= $2`,
    [[hostId, clientId], startedAt],
  );
  const noteIds = notes.rows.map((r) => r.id);
  await c.query('delete from public.email_outbox where dedupe_key = any($1)', [noteIds.map((n) => `notification/${n}`)]);
  await c.query('delete from public.notifications where id = any($1)', [noteIds]);
  await c.end();
});

test.describe('reporte "no coincide con las fotos"', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');

  test('sin sesión, reportar pide entrar primero', async ({ page }) => {
    await page.goto(`/es/listings/${listingId}`);
    await page.getByRole('link', { name: '¿Las fotos no coinciden? Repórtalo' }).click();
    await expect(page).toHaveURL(/\/es\/login\?next=/);
  });

  test.describe('cliente1 reporta', () => {
    test.use({ storageState: authFile('cliente1') });
    test('escribe qué no coincide y no puede reportar dos veces', async ({ page }) => {
      await page.goto(`/es/listings/${listingId}`);
      await page.getByRole('link', { name: '¿Las fotos no coinciden? Repórtalo' }).click();
      await expect(page.locator('h1')).toHaveText('Reportar: no coincide con las fotos');
      await expect(page.getByText(TITLE)).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.getByLabel('¿Qué no coincide?').fill(REASON);
      await page.getByRole('button', { name: 'Enviar reporte' }).click();
      await expect(page.getByText('Gracias. Recibimos tu reporte')).toBeVisible({ timeout: 30_000 });

      await page.goto(`/es/report/${listingId}`);
      await expect(page.getByText('Ya reportaste esta publicación.')).toBeVisible();
    });
  });

  test.describe('host1 no reporta lo suyo', () => {
    test.use({ storageState: authFile('host1') });
    test('ve el aviso en lugar del formulario', async ({ page }) => {
      await page.goto(`/es/report/${listingId}`);
      await expect(page.getByText('Es tu publicación: no puedes reportarla.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Enviar reporte' })).toHaveCount(0);
    });
  });

  test.describe('soporte1 decide', () => {
    test.use({ storageState: authFile('soporte1') });
    test('ve el reporte en la cola y pausa la publicación con motivo', async ({ page }) => {
      await page.goto('/admin/reports');
      await expect(page.locator('h1')).toHaveText('Reportes de fotos');
      await page.getByRole('link', { name: new RegExp(TITLE) }).click();
      await expect(page.locator('h1')).toHaveText(TITLE);
      await expect(page.getByText(REASON)).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.getByRole('button', { name: 'Pausar la publicación' }).click();
      await expect(page.getByText('Escribe el motivo.')).toBeVisible({ timeout: 30_000 });
      await page.getByLabel('Motivo').fill('Las fotos son de otro lugar');
      await page.getByRole('button', { name: 'Pausar la publicación' }).click();
      await expect(page.getByText('Publicación pausada. Avisamos al Host y a quien reportó.')).toBeVisible({ timeout: 30_000 });

      await page.goto('/admin/reports');
      await expect(page.getByRole('link', { name: new RegExp(TITLE) })).toHaveCount(0);
    });
  });

  test.describe('host1 la corrige', () => {
    test.use({ storageState: authFile('host1') });
    test('lee el motivo, no puede reanudarla y la envía a revisión', async ({ page }) => {
      await page.goto(`/es/host/listings/${listingId}`);
      await expect(page.getByText('Pausamos esta publicación por un reporte: Las fotos son de otro lugar')).toBeVisible();
      const aside = page.getByRole('complementary');
      await expect(aside.getByRole('heading', { name: 'Pausada por Producette' })).toBeVisible();
      await expect(aside.getByRole('button', { name: 'Reanudar' })).toHaveCount(0);
      await page.waitForLoadState('networkidle');
      await aside.getByRole('button', { name: 'Enviar a revisión' }).click();
      await expect(aside.getByText(/Enviada a revisión el/)).toBeVisible({ timeout: 30_000 });

      // Out of the public until the panel approves it.
      const response = await page.goto(`/es/listings/${listingId}`);
      expect(response?.status()).toBe(404);
    });
  });

  test.describe('cliente1 recibe el aviso', () => {
    test.use({ storageState: authFile('cliente1') });
    test('sin decir si se pausó o se descartó', async ({ page }) => {
      await page.goto('/es/notifications');
      await expect(page.getByText('Revisamos tu reporte').first()).toBeVisible();
      await expect(page.getByText(new RegExp(`Gracias por avisarnos sobre "${TITLE}"`))).toBeVisible();
    });
  });
});
