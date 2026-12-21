import { expect, test, type Browser, type Page } from '@playwright/test';
import { Client } from 'pg';
import { authFile, hasSeed, scrollsSideways, seedEmail } from './support';

// Quotes (N7 part 7a), end to end: host1 sends a quote from the chat of a paused conversation,
// the card reaches cliente2 without reloading (Client view: price, Pago Protegido and total; Host
// view: commission and net), the chat reopens, the card turns "Vista" for the Host when cliente2
// has it open, and host1 withdraws it. This pair (cliente2 ↔ host1) is used only here, so other
// specs never touch its conversation. The listing and the conversation are built in the
// database; host1 is verified by hosts.setup.ts and gets an active payout account here (dev has
// no real Stripe account for the seed users). Everything is removed at the end.
test.describe.configure({ mode: 'serial' });

const stamp = Date.now();
const LISTING = `E2E Cotizaciones ${stamp}`;
const QUOTE = `Rodaje de un comercial ${stamp}`;
const STRIPE_ACCOUNT = 'acct_e2e_quotes';
let listingId = '';
let hostId = '';
let clientId = '';
let conversationId = '';
let createdStripeRow = false;
const startedAt = new Date();

async function sql(text: string, values: unknown[] = []) {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    return (await c.query(text, values)).rows;
  } finally {
    await c.end();
  }
}

/** Opens the conversation as a seed user and waits until its Realtime channel listens. */
async function openAs(browser: Browser, user: 'cliente2' | 'host1'): Promise<Page> {
  const context = await browser.newContext({ storageState: authFile(user) });
  const page = await context.newPage();
  await page.goto(user === 'cliente2' ? `/es/account/messages/${conversationId}` : `/es/host/messages/${conversationId}`);
  await expect(page.locator('[data-realtime="on"]')).toBeVisible({ timeout: 30_000 });
  return page;
}

/** The calendar date in Miami `days` days from now (YYYY-MM-DD). */
function miamiDate(days: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(Date.now() + days * 86_400_000));
}

test.beforeAll(async () => {
  if (!hasSeed || !process.env.DATABASE_URL) return;
  hostId = (await sql('select id from auth.users where email = $1', [seedEmail('host1')]))[0].id;
  clientId = (await sql('select id from auth.users where email = $1', [seedEmail('cliente2')]))[0].id;
  const [listing] = await sql(
    `insert into public.listings (host_user_id, kind, type_key, status, primary_locale, title_es, description_es, hourly_price_cents,
       min_hours, capacity, zone_key, approx_lat, approx_lng, published_at)
     values ($1, 'location', 'loft-o-estudio', 'published', 'es', $2, 'Loft para la prueba de cotizaciones.', 15000, 3, 20, 'wynwood', 25.801, -80.2, now())
     returning id`,
    [hostId, LISTING],
  );
  listingId = listing!.id;
  await sql(`insert into public.listing_locations (listing_id, address, lat, lng) values ($1, '250 NW 23rd St, Miami', 25.8005, -80.1994)`, [listingId]);
  for (let weekday = 1; weekday <= 7; weekday++) {
    await sql('insert into public.listing_weekly_hours (listing_id, weekday, start_minute, duration_minutes) values ($1, $2, 480, 720)', [listingId, weekday]);
  }
  const inserted = await sql(
    `insert into public.host_stripe_accounts (user_id, stripe_account_id, transfers_status) values ($1, $2, 'active')
     on conflict (user_id) do nothing returning user_id`,
    [hostId, STRIPE_ACCOUNT],
  );
  createdStripeRow = inserted.length === 1;
  // A chat that reached 20 messages: the quote reopens it.
  const [conv] = await sql(
    `insert into public.conversations (client_user_id, host_user_id, message_count) values ($1, $2, 20)
     on conflict (client_user_id, host_user_id) do update set message_count = 20 returning id`,
    [clientId, hostId],
  );
  conversationId = conv!.id;
});

test.afterAll(async () => {
  if (!listingId) return;
  const quotes = (await sql('select id from public.quotes where conversation_id = $1', [conversationId])).map((r) => r.id);
  await sql('delete from public.messages where conversation_id = $1', [conversationId]);
  await sql('delete from public.quote_lines where quote_id = any($1)', [quotes]);
  await sql('delete from public.quotes where id = any($1)', [quotes]);
  await sql('delete from public.booking_requests where conversation_id = $1', [conversationId]);
  await sql('delete from public.conversations where id = $1', [conversationId]);
  for (const table of ['listing_photos', 'listing_locations', 'listing_weekly_hours', 'listing_calendar_blocks', 'listing_rankings']) {
    await sql(`delete from public.${table} where listing_id = $1`, [listingId]);
  }
  await sql('delete from public.listings where id = $1', [listingId]);
  if (createdStripeRow) await sql('delete from public.host_stripe_accounts where user_id = $1 and stripe_account_id = $2', [hostId, STRIPE_ACCOUNT]);
  const notes = (
    await sql(`select id from public.notifications where user_id = any($1) and kind like 'quote-%' and created_at >= $2`, [[hostId, clientId], startedAt])
  ).map((r) => r.id);
  await sql('delete from public.email_outbox where dedupe_key = any($1)', [notes.map((n) => `notification/${n}`)]);
  await sql('delete from public.notifications where id = any($1)', [notes]);
});

test.describe('cotizaciones desde el chat', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');

  test('host1 cotiza, la tarjeta llega a los dos sin recargar, queda Vista y la retira', async ({ browser }) => {
    test.setTimeout(180_000); // two browsers and a form
    const client = await openAs(browser, 'cliente2');
    const host = await openAs(browser, 'host1');
    try {
      await expect(client.getByText('El chat está en pausa')).toBeVisible();

      // The form, from the chat's "Enviar cotización".
      await host.getByRole('link', { name: 'Enviar cotización' }).click();
      await expect(host).toHaveURL(new RegExp(`/es/host/quotes/new\\?conversation=${conversationId}$`));
      await expect(host.getByRole('heading', { name: 'Cotizar a Cliente D.' })).toBeVisible();
      await host.waitForLoadState('networkidle');
      await host.getByLabel('Publicación', { exact: true }).selectOption({ label: LISTING });
      await host.getByLabel('Fecha', { exact: true }).fill(miamiDate(6));
      await host.getByLabel('Inicio', { exact: true }).selectOption('600'); // 10:00
      await host.getByLabel('Horas', { exact: true }).selectOption('4');
      await host.getByLabel('Título', { exact: true }).fill(QUOTE);
      await host.getByLabel('Cláusula adicional (opcional)').fill('Incluye la zona de carga para 2 camiones.');
      // 4 h × $150 = $600; the Client pays $630 with the 5%.
      await expect(host.getByText(/El Cliente ve .*630/)).toBeVisible();
      expect(await scrollsSideways(host)).toBe(false);
      await host.getByRole('button', { name: 'Enviar cotización' }).click();
      await expect(host).toHaveURL(new RegExp(`/es/host/messages/${conversationId}$`), { timeout: 30_000 });

      // The Host's card: commission and net, and the withdraw button.
      const hostCard = host.getByRole('article', { name: QUOTE });
      await expect(hostCard).toBeVisible({ timeout: 30_000 });
      await expect(hostCard.getByText('Cotización formal')).toBeVisible();
      await expect(hostCard.getByText('Recibes')).toBeVisible();
      await expect(hostCard.getByText(/Comisión de Producette/)).toBeVisible();
      await expect(hostCard.getByText('Incluye la zona de carga para 2 camiones.')).toBeVisible();

      // The Client's card arrives live: price, Pago Protegido and total; never the commission.
      const clientCard = client.getByRole('article', { name: QUOTE });
      await expect(clientCard).toBeVisible({ timeout: 15_000 });
      await expect(clientCard.getByText('Pago Protegido (5%)')).toBeVisible();
      await expect(clientCard.getByText('Total que pagas')).toBeVisible();
      await expect(clientCard).toContainText('630');
      await expect(clientCard.getByText('Recibes')).toHaveCount(0);
      await expect(clientCard.getByText(/Comisión/)).toHaveCount(0);
      await expect(clientCard.getByRole('button', { name: 'Retirar' })).toHaveCount(0);
      // The quote reopened the paused chat.
      await expect(client.getByRole('textbox', { name: 'Mensaje' })).toBeVisible({ timeout: 15_000 });
      await expect(client.getByText('El chat está en pausa')).toHaveCount(0);

      // cliente2 has the conversation open: the quote is "Vista" and the Host sees it without reloading.
      await expect
        .poll(async () => (await sql('select status from public.quotes where conversation_id = $1', [conversationId]))[0]?.status, { timeout: 15_000 })
        .toBe('viewed');
      await expect(hostCard.getByText('Vista', { exact: true })).toBeVisible({ timeout: 15_000 });

      // host1 withdraws it; both cards update.
      await host.waitForLoadState('networkidle');
      await hostCard.getByRole('button', { name: 'Retirar' }).click();
      await hostCard.getByRole('button', { name: 'Sí, retirar' }).click();
      await expect(hostCard.getByText('Retirada', { exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(hostCard.getByRole('button', { name: 'Retirar' })).toHaveCount(0);
      await expect(clientCard.getByText('Retirada', { exact: true })).toBeVisible({ timeout: 15_000 });
    } finally {
      await client.context().close();
      await host.context().close();
    }
  });

  test.describe('cliente2 en sus avisos y su bandeja', () => {
    test.use({ storageState: authFile('cliente2') });
    test('ve el aviso de la cotización y del retiro, y "Cotización" en la lista', async ({ page }) => {
      await page.goto('/es/notifications');
      await expect(page.getByText(`"${QUOTE}". Revísala en el chat antes de que venza.`)).toBeVisible();
      await expect(page.getByText(`El Host retiró la cotización "${QUOTE}".`)).toBeVisible();
      await page.goto('/es/account/messages');
      await expect(page.getByRole('link').filter({ hasText: 'Host U.' })).toContainText('Cotización');
    });
  });

  test.describe('en teléfono', () => {
    test.use({ storageState: authFile('host1'), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    test('el formulario y la tarjeta caben sin desplazarse de lado', async ({ page }) => {
      await page.goto(`/es/host/quotes/new?conversation=${conversationId}`);
      await expect(page.getByRole('button', { name: 'Enviar cotización' })).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);
      await page.goto(`/es/host/messages/${conversationId}`);
      await expect(page.getByRole('article', { name: QUOTE })).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);
    });
  });

  test.describe('cliente2 no cotiza', () => {
    test.use({ storageState: authFile('cliente2') });
    test('la página de cotizar no se abre para el Cliente de la conversación', async ({ page }) => {
      // Without a Host profile the Host layout sends to "Hazte Host"; with one, the page 404s.
      const res = await page.goto(`/es/host/quotes/new?conversation=${conversationId}`);
      expect(res?.status() === 404 || /\/es\/become-a-host$/.test(page.url())).toBe(true);
      await expect(page.getByLabel('Título')).toHaveCount(0);
    });
  });
});
