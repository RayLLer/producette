import { expect, test } from '@playwright/test';
import { Client } from 'pg';
import { authFile, hasSeed, seedEmail } from './support';

// Booking requests (N6 part 1), end to end: without a session the form asks to log in first;
// cliente1 sends a request from the listing page, host1 sees it with the Client's profile and
// declines it, and cliente1 sees the result and the notification. The listing (open every day
// 08:00–20:00) is built in the database; host1 is verified by hosts.setup.ts. Everything is
// removed at the end.
test.describe.configure({ mode: 'serial' });

const stamp = Date.now();
const TITLE = `E2E Solicitud ${stamp}`;
// A week ahead in Miami, so the 48 h notice never gets in the way.
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(Date.now() + 7 * 86_400_000));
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
     values ($1, 'location', 'loft-o-estudio', 'published', 'es', $2, 'Loft para la prueba de solicitudes.', 15000, 3, 20, 'wynwood', 25.801, -80.2, now())
     returning id`,
    [hostId, TITLE],
  );
  listingId = rows[0].id;
  await c.query(`insert into public.listing_locations (listing_id, address, lat, lng) values ($1, '250 NW 23rd St, Miami', 25.8005, -80.1994)`, [listingId]);
  for (let weekday = 1; weekday <= 7; weekday++) {
    await c.query('insert into public.listing_weekly_hours (listing_id, weekday, start_minute, duration_minutes) values ($1, $2, 480, 720)', [listingId, weekday]);
  }
  await c.end();
});

test.afterAll(async () => {
  if (!listingId) return;
  const c = await pg();
  await c.query('delete from public.booking_requests where listing_id = $1', [listingId]);
  await c.query(
    `delete from public.conversations c where c.client_user_id = $1 and c.host_user_id = $2
       and not exists (select 1 from public.booking_requests r where r.conversation_id = c.id)
       and not exists (select 1 from public.messages m where m.conversation_id = c.id)`,
    [clientId, hostId],
  );
  for (const table of ['listing_photos', 'listing_locations', 'listing_weekly_hours', 'listing_calendar_blocks', 'listing_rankings']) {
    await c.query(`delete from public.${table} where listing_id = $1`, [listingId]);
  }
  await c.query('delete from public.listings where id = $1', [listingId]);
  const notes = await c.query(
    `select id from public.notifications where user_id = any($1) and kind like 'booking-request-%' and created_at >= $2 and params->>'title' = $3`,
    [[hostId, clientId], startedAt, TITLE],
  );
  const noteIds = notes.rows.map((r) => r.id);
  await c.query('delete from public.email_outbox where dedupe_key = any($1)', [noteIds.map((n) => `notification/${n}`)]);
  await c.query('delete from public.notifications where id = any($1)', [noteIds]);
  await c.end();
});

test.describe('solicitudes de cotización', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');

  test('sin sesión, solicitar pide entrar y vuelve con lo elegido', async ({ page }) => {
    await page.goto(`/es/listings/${listingId}?date=${day}`);
    const form = page.getByRole('form', { name: 'Solicitar una cotización' });
    await expect(form).toBeVisible();
    await page.waitForLoadState('networkidle');
    await form.getByLabel('Personas').fill('6');
    await form.getByRole('button', { name: 'Solicitar cotización' }).click();
    await expect(page).toHaveURL(/\/es\/login\?next=.*people%3D6/, { timeout: 30_000 });
  });

  test.describe('cliente1 envía', () => {
    test.use({ storageState: authFile('cliente1') });
    test('elige horario, personas y tipo, y la ve en Mis solicitudes', async ({ page }) => {
      await page.goto(`/es/listings/${listingId}?date=${day}`);
      const form = page.getByRole('form', { name: 'Solicitar una cotización' });
      await page.waitForLoadState('networkidle');
      await expect(form.getByRole('group', { name: 'Horas' })).toContainText('3 horas'); // the listing's minimum
      await form.getByRole('button', { name: 'Una hora más' }).click();
      await expect(form.getByRole('group', { name: 'Horas' })).toContainText('4 horas');
      await form.getByLabel('Personas').fill('6');
      await form.getByLabel('Tipo de producción').selectOption({ label: 'Videoclip' });
      await form.getByRole('button', { name: 'Solicitar cotización' }).click();

      await expect(page).toHaveURL(/\/es\/account\/requests\?sent=/, { timeout: 30_000 });
      await expect(page.getByRole('heading', { name: 'Solicitud enviada a Host U.' })).toBeVisible();
      const item = page.getByRole('article').filter({ hasText: TITLE });
      await expect(item.getByText('Esperando respuesta')).toBeVisible();
      await expect(item.getByText(/6 personas · Videoclip/)).toBeVisible();
      await expect(item.getByText(/4 horas/)).toBeVisible();

      // One open request per listing.
      await page.goto(`/es/listings/${listingId}?date=${day}`);
      await page.waitForLoadState('networkidle');
      await page.getByRole('form', { name: 'Solicitar una cotización' }).getByRole('button', { name: 'Solicitar cotización' }).click();
      await expect(page.getByText('Ya tienes una solicitud abierta para esta publicación.', { exact: false })).toBeVisible({ timeout: 30_000 });
    });
  });

  test.describe('host1 responde', () => {
    test.use({ storageState: authFile('host1') });
    test('la ve con el perfil del Cliente y la declina', async ({ page }) => {
      await page.goto('/es/host/requests');
      await expect(page.locator('h1')).toHaveText('Solicitudes');
      const item = page.getByRole('article').filter({ hasText: TITLE });
      await expect(item.getByText('De Cliente U.')).toBeVisible();
      await item.getByRole('link', { name: 'Ver la solicitud' }).click();

      await expect(page.getByRole('heading', { name: 'Quién la envía' })).toBeVisible();
      await expect(page.getByText(/Responde antes del/)).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.getByRole('button', { name: 'Declinar' }).click();
      await page.getByRole('button', { name: 'Sí, declinar' }).click();
      await expect(page.getByText('Declinada')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole('button', { name: 'Declinar' })).toHaveCount(0);
    });
  });

  test.describe('cliente1 recibe la respuesta', () => {
    test.use({ storageState: authFile('cliente1') });
    test('ve la solicitud declinada y el aviso', async ({ page }) => {
      await page.goto('/es/account/requests');
      await expect(page.getByRole('article').filter({ hasText: TITLE }).getByText('Declinada')).toBeVisible();
      await page.goto('/es/notifications');
      await expect(page.getByText(new RegExp(`El Host declinó tu solicitud para "${TITLE}"`))).toBeVisible();
    });
  });
});
