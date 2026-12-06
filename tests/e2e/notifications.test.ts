import { expect, test } from '@playwright/test';
import { Client } from 'pg';
import { authFile, hasSeed, seedEmail } from './support';

// Notification center (N1) with cliente1's saved session.
test.describe('centro de notificaciones', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');
  test.use({ storageState: authFile('cliente1') });

  test('un aviso aparece en la campana, se abre y queda leído', async ({ page, request }) => {
    const email = seedEmail('cliente1');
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

      await page.goto('/es/notifications');
      await expect(page.getByRole('link', { name: 'Notificaciones, 1 sin leer' })).toBeVisible();
      await expect(page.getByText('Notificación de prueba')).toBeVisible();

      await page.waitForLoadState('networkidle');
      await page.getByRole('button', { name: /Notificación de prueba/ }).first().click();
      await expect(page.getByRole('link', { name: 'Notificaciones', exact: true })).toBeVisible();

      const row = await pg.query('select read_at from public.notifications where id = $1', [id]);
      expect(row.rows[0].read_at).not.toBeNull();
      await pg.query('delete from public.notifications where id = $1', [id]);
    } finally {
      await pg.end();
    }
  });
});

test('sin secreto, la ruta de prueba de avisos responde 401', async ({ request }) => {
  const res = await request.post('/api/internal/notification-test', { data: { email: 'x@example.com' } });
  expect(res.status()).toBe(401);
});
