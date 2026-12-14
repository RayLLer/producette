import { expect, test } from '@playwright/test';
import { Client } from 'pg';
import { authFile, hasSeed, seedEmail } from './support';

// The Host's calendar (N4 part 2): with one listing chosen, tapping a free half hour blocks it
// and tapping it again frees it; with "Todas" the hours can only be seen. The listing (open
// every day 09:00–17:00) is built in the database and removed at the end.
const TITLE = `E2E Calendario ${Date.now()}`;
let listingId = '';
// A date a week ahead, in Miami, so its hours are never in the past.
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(Date.now() + 7 * 86_400_000));

test.beforeAll(async () => {
  if (!hasSeed || !process.env.DATABASE_URL) return;
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  const { rows } = await c.query(
    `insert into public.listings (host_user_id, kind, type_key, primary_locale, title_es, buffer_minutes)
     select id, 'location', 'loft-o-estudio', 'es', $2, 60 from auth.users where email = $1 returning id`,
    [seedEmail('host1'), TITLE],
  );
  listingId = rows[0].id;
  for (let weekday = 1; weekday <= 7; weekday++) {
    await c.query('insert into public.listing_weekly_hours (listing_id, weekday, start_minute, duration_minutes) values ($1, $2, 540, 480)', [listingId, weekday]);
  }
  await c.end();
});

test.afterAll(async () => {
  if (!listingId) return;
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  for (const table of ['listing_calendar_blocks', 'listing_weekly_hours']) {
    await c.query(`delete from public.${table} where listing_id = $1`, [listingId]);
  }
  await c.query('delete from public.listings where id = $1', [listingId]);
  await c.end();
});

test.describe('calendario del Host', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');
  test.use({ storageState: authFile('host1') });

  test('con una publicación elegida, tocar una media hora la bloquea y la libera', async ({ page }) => {
    await page.goto(`/es/host/calendar?d=${day}`);
    await expect(page.locator('h1')).toHaveText('Calendario');
    await expect(page.getByText('Elige una publicación arriba para bloquear horas.')).toBeVisible();

    await page.getByRole('navigation', { name: 'Publicaciones del calendario' }).getByRole('link', { name: TITLE }).click();
    await expect(page.getByText('Toca una media hora libre para bloquearla, o una bloqueada para liberarla.')).toBeVisible();
    await page.waitForLoadState('networkidle');

    const free = page.getByRole('button', { name: `10:00, ${TITLE}: Libre` });
    await free.click();
    const blocked = page.getByRole('button', { name: `10:00, ${TITLE}: Bloqueado` });
    await expect(blocked).toHaveAttribute('aria-pressed', 'true'); // optimistic
    // The buttons are disabled while the action runs; enabled again = the server saved it.
    await expect(blocked).toBeEnabled({ timeout: 30_000 });

    await page.reload();
    await expect(page.getByRole('button', { name: `10:00, ${TITLE}: Bloqueado` })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: `10:00, ${TITLE}: Bloqueado` }).click();
    await expect(page.getByRole('button', { name: `10:00, ${TITLE}: Libre` })).toBeEnabled({ timeout: 30_000 });
    await page.reload();
    await expect(page.getByRole('button', { name: `10:00, ${TITLE}: Libre` })).toBeVisible();
    // Outside the weekly hours there is nothing to tap.
    await expect(page.getByRole('button', { name: `08:00, ${TITLE}: Cerrado` })).toHaveCount(0);
  });
});
