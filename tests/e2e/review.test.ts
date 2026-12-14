import { expect, test } from '@playwright/test';
import { Client } from 'pg';
import { authFile, hasSeed, seedEmail } from './support';

// Review flow (N3, part 4a), end to end: host1 sends a listing, admin1 approves it in the panel,
// host1 sees it published and pauses/resumes it; a second listing is rejected with a reason.
// The listings are built directly in the database (complete, 5 photo rows) so the test stays
// on the review itself. Everything is restored at the end: host1's identity, payout account and
// founder number, the listings, and the notifications/emails it created. The panel decisions
// stay in audit_log, as any admin action does.
test.describe.configure({ mode: 'serial' });

const stamp = Date.now();
const APPROVE = `E2E Revisión aprobar ${stamp}`;
const REJECT = `E2E Revisión rechazar ${stamp}`;
const ids: Record<string, string> = {};
let hostId = '';
let saved: { verifiedAt: string | null; founder: number | null; payouts: boolean } = { verifiedAt: null, founder: null, payouts: false };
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
  const acc = await c.query('select identity_verified_at from public.accounts where id = $1', [hostId]);
  const prof = await c.query(`select founder_number from public.profiles where user_id = $1 and segment = 'host'`, [hostId]);
  const pay = await c.query('select 1 from public.host_stripe_accounts where user_id = $1', [hostId]);
  saved = { verifiedAt: acc.rows[0].identity_verified_at, founder: prof.rows[0].founder_number, payouts: pay.rowCount === 1 };

  await c.query('update public.accounts set identity_verified_at = coalesce(identity_verified_at, now()) where id = $1', [hostId]);
  if (!saved.payouts) {
    await c.query('insert into public.host_stripe_accounts (user_id, stripe_account_id) values ($1, $2)', [hostId, `acct_test_e2e_${stamp}`]);
  }
  for (const [key, title] of [['approve', APPROVE], ['reject', REJECT]] as const) {
    const { rows } = await c.query(
      `insert into public.listings (host_user_id, kind, type_key, primary_locale, title_es, description_es, hourly_price_cents,
         min_hours, capacity, zone_key, approx_lat, approx_lng)
       values ($1, 'location', 'loft-o-estudio', 'es', $2, 'Loft para la prueba de revisión.', 15000, 3, 20, 'wynwood', 25.801, -80.2)
       returning id`,
      [hostId, title],
    );
    ids[key] = rows[0].id;
    await c.query(`insert into public.listing_locations (listing_id, address, lat, lng) values ($1, '250 NW 23rd St, Miami', 25.8005, -80.1994)`, [ids[key]]);
    for (let i = 0; i < 5; i++) {
      await c.query('insert into public.listing_photos (id, listing_id, position, width, height) values (gen_random_uuid(), $1, $2, 1600, 1200)', [ids[key], i]);
    }
    // Weekly hours (N4): Monday to Friday, 09:00–17:00.
    for (let weekday = 1; weekday <= 5; weekday++) {
      await c.query('insert into public.listing_weekly_hours (listing_id, weekday, start_minute, duration_minutes) values ($1, $2, 540, 480)', [ids[key], weekday]);
    }
  }
  await c.end();
});

test.afterAll(async () => {
  if (!hostId) return;
  const c = await pg();
  const list = Object.values(ids);
  for (const table of ['listing_photos', 'listing_locations', 'listing_feature_links', 'listing_service_zones', 'listing_weekly_hours', 'listing_calendar_blocks']) {
    await c.query(`delete from public.${table} where listing_id = any($1)`, [list]);
  }
  await c.query('delete from public.listings where id = any($1)', [list]);
  await c.query('update public.accounts set identity_verified_at = $1 where id = $2', [saved.verifiedAt, hostId]);
  await c.query(`update public.profiles set founder_number = $1 where user_id = $2 and segment = 'host'`, [saved.founder, hostId]);
  if (!saved.payouts) await c.query('delete from public.host_stripe_accounts where user_id = $1', [hostId]);
  const notes = await c.query(
    `select id from public.notifications where user_id = $1 and kind in ('listing-approved', 'listing-rejected', 'host-founder') and created_at >= $2`,
    [hostId, startedAt],
  );
  const noteIds = notes.rows.map((r) => r.id);
  await c.query('delete from public.email_outbox where dedupe_key = any($1)', [noteIds.map((n) => `notification/${n}`)]);
  await c.query('delete from public.notifications where id = any($1)', [noteIds]);
  await c.end();
});

test.describe('revisión de publicaciones', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');

  test.describe('host1 envía', () => {
    test.use({ storageState: authFile('host1') });
    test('envía las dos publicaciones a revisión, con la declaración', async ({ page }) => {
      for (const key of ['approve', 'reject']) {
        await page.goto(`/es/host/listings/${ids[key]}`);
        const aside = page.getByRole('complementary');
        await expect(aside.getByRole('heading', { name: 'Lista para enviar' })).toBeVisible();
        await page.waitForLoadState('networkidle');
        // The declaration is required: the browser does not send without it (the server checks too).
        const declaration = aside.getByLabel(/Declaro que soy propietario/);
        await expect(declaration).toHaveAttribute('required', '');
        await declaration.check();
        await aside.getByRole('button', { name: 'Enviar a revisión' }).click();
        await expect(aside.getByRole('heading', { name: 'En revisión' })).toBeVisible({ timeout: 30_000 });
        await expect(page.getByText('Mientras está en revisión no se puede editar.')).toBeVisible();
      }
    });
  });

  test.describe('admin1 decide', () => {
    test.use({ storageState: authFile('admin1') });
    test('aprueba una con motivo y rechaza la otra', async ({ page }) => {
      await page.goto('/admin/review');
      await expect(page.locator('h1')).toHaveText('Revisión de publicaciones');
      await page.getByRole('link', { name: new RegExp(APPROVE) }).click();
      await expect(page.locator('h1')).toHaveText(APPROVE);
      await expect(page.getByText('250 NW 23rd St, Miami', { exact: false })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.getByRole('button', { name: 'Aprobar y publicar' }).click();
      await expect(page.getByText('Escribe el motivo.')).toBeVisible();
      await page.getByLabel('Motivo').fill('Prueba e2e: todo en orden');
      await page.getByRole('button', { name: 'Aprobar y publicar' }).click();
      await expect(page.getByText('Publicación aprobada y publicada.')).toBeVisible({ timeout: 30_000 });

      await page.goto(`/admin/review/${ids.reject}`);
      await page.waitForLoadState('networkidle');
      await page.getByLabel('Motivo').fill('Faltan fotos del acceso de carga');
      await page.getByRole('button', { name: 'Rechazar' }).click();
      await expect(page.getByText('Publicación rechazada. El Host recibió el motivo: Faltan fotos del acceso de carga')).toBeVisible({ timeout: 30_000 });

      await page.goto('/admin/review');
      await expect(page.getByRole('link', { name: new RegExp(`${stamp}`) })).toHaveCount(0);
    });
  });

  test.describe('host1 ve el resultado', () => {
    test.use({ storageState: authFile('host1') });
    test('la aprobada está publicada y se pausa y reanuda; la rechazada muestra el motivo', async ({ page }) => {
      await page.goto(`/es/host/listings/${ids.approve}`);
      const aside = page.getByRole('complementary');
      await expect(aside.getByRole('heading', { name: 'Publicada' })).toBeVisible();
      await page.waitForLoadState('networkidle');
      // Server actions: under the load of the full suite they can take more than the default 10 s.
      await aside.getByRole('button', { name: 'Pausar' }).click();
      await expect(aside.getByRole('heading', { name: 'Pausada' })).toBeVisible({ timeout: 30_000 });
      await aside.getByRole('button', { name: 'Reanudar' }).click();
      await expect(aside.getByRole('heading', { name: 'Publicada' })).toBeVisible({ timeout: 30_000 });

      await page.goto(`/es/host/listings/${ids.reject}`);
      await expect(page.getByText('El equipo de Producette la rechazó: Faltan fotos del acceso de carga')).toBeVisible();
      await expect(page.getByRole('complementary').getByRole('heading', { name: 'Lista para enviar' })).toBeVisible();

      await page.goto('/es/notifications');
      await expect(page.getByText('Tu publicación está publicada').first()).toBeVisible();
      await expect(page.getByText('Tu publicación necesita cambios').first()).toBeVisible();
    });
  });
});
