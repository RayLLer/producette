import { expect, test, type Browser, type Page } from '@playwright/test';
import { Client } from 'pg';
import { authFile, hasSeed, scrollsSideways, seedEmail } from './support';

// Chat (N6 part 2a), end to end: cliente2 contacts fundador1 from a listing, the messages reach
// the other side without reloading (Realtime), contact data goes out masked, the counter warns at
// 18 and pauses at 20, and soporte1 reviews the conversation in "Mensajes bloqueados". This pair
// (cliente2 ↔ fundador1) is used only here, so other specs never touch its conversation. The
// listing is built in the database; fundador1 is verified by hosts.setup.ts. Everything is
// removed at the end (audit_log is insert-only: its rows stay, like in the other panel specs).
test.describe.configure({ mode: 'serial' });

const stamp = Date.now();
const TITLE = `E2E Chat ${stamp}`;
let listingId = '';
let hostId = '';
let clientId = '';
let conversationId = '';
const startedAt = new Date();

async function pg() {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  return c;
}

async function sql(text: string, values: unknown[] = []) {
  const c = await pg();
  try {
    return (await c.query(text, values)).rows;
  } finally {
    await c.end();
  }
}

/** Opens the conversation as a seed user and waits until its Realtime channel listens. */
async function openAs(browser: Browser, user: 'cliente2' | 'fundador1'): Promise<Page> {
  const context = await browser.newContext({ storageState: authFile(user) });
  const page = await context.newPage();
  await page.goto(user === 'cliente2' ? `/es/account/messages/${conversationId}` : `/es/host/messages/${conversationId}`);
  await expect(page.locator('[data-realtime="on"]')).toBeVisible({ timeout: 30_000 });
  return page;
}

async function send(page: Page, text: string) {
  const box = page.getByRole('textbox', { name: 'Mensaje' });
  await box.fill(text);
  await page.getByRole('button', { name: 'Enviar', exact: true }).click();
  // Sent: the box empties, or it's gone because that message paused the chat.
  await expect.poll(async () => (await box.count()) === 0 || (await box.inputValue()) === '', { timeout: 30_000 }).toBe(true);
}

test.beforeAll(async () => {
  if (!hasSeed || !process.env.DATABASE_URL) return;
  const c = await pg();
  hostId = (await c.query('select id from auth.users where email = $1', [seedEmail('fundador1')])).rows[0].id;
  clientId = (await c.query('select id from auth.users where email = $1', [seedEmail('cliente2')])).rows[0].id;
  const { rows } = await c.query(
    `insert into public.listings (host_user_id, kind, type_key, status, primary_locale, title_es, description_es, hourly_price_cents,
       min_hours, capacity, zone_key, approx_lat, approx_lng, published_at)
     values ($1, 'location', 'loft-o-estudio', 'published', 'es', $2, 'Loft para la prueba del chat.', 15000, 3, 20, 'wynwood', 25.801, -80.2, now())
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
  const conv = await c.query('select id from public.conversations where client_user_id = $1 and host_user_id = $2', [clientId, hostId]);
  for (const { id } of conv.rows) {
    await c.query('delete from public.message_blocks where conversation_id = $1', [id]);
    await c.query('delete from public.messages where conversation_id = $1', [id]);
    await c.query('delete from public.booking_requests where conversation_id = $1', [id]);
    await c.query('delete from public.conversations where id = $1', [id]);
  }
  for (const table of ['listing_photos', 'listing_locations', 'listing_weekly_hours', 'listing_calendar_blocks', 'listing_rankings']) {
    await c.query(`delete from public.${table} where listing_id = $1`, [listingId]);
  }
  await c.query('delete from public.listings where id = $1', [listingId]);
  const notes = await c.query(`select id from public.notifications where user_id = any($1) and kind = 'chat-message' and created_at >= $2`, [
    [hostId, clientId],
    startedAt,
  ]);
  const noteIds = notes.rows.map((r) => r.id);
  await c.query('delete from public.email_outbox where dedupe_key = any($1)', [noteIds.map((n) => `notification/${n}`)]);
  await c.query('delete from public.notifications where id = any($1)', [noteIds]);
  await c.end();
});

test.describe('chat antes del contrato', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');

  test.describe('cliente2 contacta', () => {
    test.use({ storageState: authFile('cliente2') });
    test('"Contactar al Host" abre la conversación con el aviso de protección', async ({ page }) => {
      await page.goto(`/es/listings/${listingId}`);
      await page.waitForLoadState('networkidle');
      await page.getByRole('button', { name: 'Contactar al Host' }).click();
      await expect(page).toHaveURL(/\/es\/account\/messages\/[0-9a-f-]{36}$/, { timeout: 30_000 });
      conversationId = page.url().split('/').pop()!;
      await expect(page.getByRole('heading', { name: 'Conversación con Host F.' })).toBeVisible();
      await expect(page.getByText('Mantén todo en Producette')).toBeVisible();
      await expect(page.getByText('Antes del contrato: 0 de 20 mensajes entre los dos.')).toBeVisible();
      await expect(page.getByText('Todavía no hay mensajes. Escribe el primero.')).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);
    });
  });

  test('los mensajes llegan sin recargar y los datos de contacto se tapan', async ({ browser }) => {
    test.setTimeout(120_000); // two browsers
    const client = await openAs(browser, 'cliente2');
    const host = await openAs(browser, 'fundador1');
    try {
      await send(client, '¿Tienen estacionamiento para 3 camiones?');
      await expect(host.getByText('¿Tienen estacionamiento para 3 camiones?')).toBeVisible({ timeout: 15_000 });

      await send(host, 'Sí. Te lo dejo en $1,500. Llámame al 305 555 1234');
      await expect(host.getByText('Ocultamos datos de contacto de tu mensaje', { exact: false })).toBeVisible();
      await expect(client.getByText('Sí. Te lo dejo en $1,500. Llámame al •••')).toBeVisible({ timeout: 15_000 });
      await expect(client.getByText('Producette ocultó datos de contacto en este mensaje.')).toBeVisible();
      await expect(client.getByText('Antes del contrato: 2 de 20 mensajes entre los dos.')).toBeVisible();
    } finally {
      await client.context().close();
      await host.context().close();
    }
    const [block] = await sql('select original_body, kinds from public.message_blocks where conversation_id = $1', [conversationId]);
    expect(block).toEqual({ original_body: 'Sí. Te lo dejo en $1,500. Llámame al 305 555 1234', kinds: ['phone'] });
  });

  test('aviso en el mensaje 18 y pausa en el 20, para los dos', async ({ browser }) => {
    test.setTimeout(120_000); // two browsers
    await sql('update public.conversations set message_count = 17 where id = $1', [conversationId]);
    const client = await openAs(browser, 'cliente2');
    const host = await openAs(browser, 'fundador1');
    try {
      await send(client, 'Mensaje 18');
      await expect(client.getByText('Quedan 2 mensajes. Con 20 el chat se pausa hasta que el Host te envíe una cotización.')).toBeVisible();
      await expect(host.getByText('Quedan 2 mensajes. Con 20 el chat se pausa hasta que envíes una cotización.')).toBeVisible({ timeout: 15_000 });
      await send(host, 'Mensaje 19');
      await send(client, 'Mensaje 20');
      await expect(client.getByText('El chat está en pausa')).toBeVisible();
      await expect(client.getByRole('textbox', { name: 'Mensaje' })).toHaveCount(0);
      await expect(host.getByText('Llegaron a 20 mensajes entre los dos. Se reabre cuando envíes una cotización.')).toBeVisible({ timeout: 15_000 });
      await expect(host.getByRole('textbox', { name: 'Mensaje' })).toHaveCount(0);
    } finally {
      await client.context().close();
      await host.context().close();
    }
  });

  test.describe('fundador1 en Modo Host', () => {
    test.use({ storageState: authFile('fundador1') });
    test('ve la conversación en Mensajes y el aviso en Notificaciones', async ({ page }) => {
      await page.goto('/es/host/messages');
      await expect(page.locator('h1')).toHaveText('Mensajes');
      const row = page.getByRole('link').filter({ hasText: 'Cliente D.' });
      await expect(row).toContainText('Mensaje 20');
      await page.goto('/es/notifications');
      await expect(page.getByText('Nuevo mensaje de Cliente D.').first()).toBeVisible();
    });
  });

  test.describe('soporte1 en el panel', () => {
    test.use({ storageState: authFile('soporte1') });
    test('con más de 3 bloqueos la conversación aparece en la cola y se marca revisada', async ({ page }) => {
      // Three more blocks (the e2e above left one), stored like the server does.
      for (let i = 1; i <= 3; i++) {
        const [m] = await sql(`insert into public.messages (conversation_id, sender_user_id, body, masked) values ($1, $2, $3, true) returning id`, [
          conversationId,
          clientId,
          `Escríbeme por ••• (${i})`,
        ]);
        await sql(
          `insert into public.message_blocks (message_id, conversation_id, sender_user_id, original_body, kinds) values ($1, $2, $3, $4, array['app'])`,
          [m!.id, conversationId, clientId, `Escríbeme por WhatsApp (${i})`],
        );
      }
      await page.goto('/admin/messages');
      await expect(page.locator('h1')).toHaveText('Mensajes bloqueados');
      await page.locator(`a[href="/admin/messages/${conversationId}"]`).click();
      await expect(page.getByText('Escríbeme por WhatsApp (3)')).toBeVisible();
      await expect(page.getByText('Escríbeme por ••• (3)')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.getByLabel('Nota').fill('Bloqueos correctos: insiste con WhatsApp.');
      await page.getByRole('button', { name: 'Marcar revisada' }).click();
      await expect(page.getByText('Conversación marcada como revisada.')).toBeVisible({ timeout: 30_000 });
      await page.goto('/admin/messages');
      await expect(page.locator(`a[href="/admin/messages/${conversationId}"]`)).toHaveCount(0);
    });
  });
});
