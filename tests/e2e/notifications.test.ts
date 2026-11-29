import { expect, test, type Page } from '@playwright/test';
import { Client } from 'pg';

try {
  process.loadEnvFile('.env.local');
} catch {
  // env provided externally
}

// Seed test users (already onboarded). One per project so parallel runs never share data.
function seedEmail(user: string) {
  const [local, domain] = process.env.SEED_EMAIL!.split('@');
  return `${local}+${user}@${domain}`;
}

async function logIn(page: Page, email: string) {
  await page.goto('/es/login');
  await page.waitForLoadState('networkidle');
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(process.env.SEED_PASSWORD!);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 60_000 });
}

test.describe('centro de notificaciones', () => {
  test.skip(!process.env.SEED_EMAIL || !process.env.SEED_PASSWORD, 'sin usuarios del seed');
  test.describe.configure({ mode: 'serial' });

  test('un aviso aparece en la campana, se abre y queda leído', async ({ page, request }, testInfo) => {
    test.setTimeout(180_000);
    const email = seedEmail(testInfo.project.name === 'telefono' ? 'cliente2' : 'cliente1');
    const pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    try {
      // Known starting point: no test notifications (a failed run may have left some) and
      // nothing else unread for this seed user.
      await pg.query(
        `delete from public.notifications
         where kind = 'test' and user_id = (select id from auth.users where email = $1)`,
        [email],
      );
      await pg.query(
        `update public.notifications set read_at = now()
         where read_at is null and user_id = (select id from auth.users where email = $1)`,
        [email],
      );

      const res = await request.post('/api/internal/notification-test', {
        headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` },
        data: { email },
      });
      expect(res.status()).toBe(200);
      const { id } = await res.json();

      await logIn(page, email);
      await page.goto('/es/notifications');
      await expect(page.getByRole('link', { name: 'Notificaciones, 1 sin leer' })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText('Notificación de prueba')).toBeVisible();

      await page.waitForLoadState('networkidle');
      await page.getByRole('button', { name: /Notificación de prueba/ }).first().click();
      await expect(page.getByRole('link', { name: 'Notificaciones', exact: true })).toBeVisible({ timeout: 30_000 });

      const row = await pg.query('select read_at from public.notifications where id = $1', [id]);
      expect(row.rows[0].read_at).not.toBeNull();
      await pg.query('delete from public.notifications where id = $1', [id]);
    } finally {
      await pg.end();
    }
  });

  test('sin secreto, la ruta de prueba responde 401', async ({ request }) => {
    const res = await request.post('/api/internal/notification-test', { data: { email: 'x@example.com' } });
    expect(res.status()).toBe(401);
  });
});
