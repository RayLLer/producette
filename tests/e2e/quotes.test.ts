import { expect, test, type Browser, type Page } from '@playwright/test';
import { Client } from 'pg';
import { authFile, hasSeed, removeContracts, scrollsSideways, seedEmail } from './support';

// Quotes (N7 parts 7a and 7b), end to end: host1 sends a quote from the chat of a paused conversation,
// the card reaches cliente2 without reloading (Client view: price, Pago Protegido and total; Host
// view: commission and net), the chat reopens, the card turns "Vista" for the Host when cliente2
// has it open, and host1 withdraws it. Then (7b) cliente2 counter-offers and host1 accepts, and
// cliente2 rejects one quote with a reason and accepts another, each seen live by the other side
// (those quotes are written in the database, like the server does). This pair (cliente2 ↔ host1) is used only here, so other
// specs never touch its conversation. The listing and the conversation are built in the
// database; host1 is verified by hosts.setup.ts and gets an active payout account here (dev has
// no real Stripe account for the seed users). Everything is removed at the end. Last (7c), cliente2
// books the listing with Reserva Inmediata, finds it in "Mis cotizaciones" and stars it, and host1
// sees it in their notices and in "Cotizaciones".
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

/**
 * A quote sent by host1 at 10:00 (Miami) `days` days from now, with its card in the chat, written
 * like the server does (the form is tested above): $600, 5% for the Client, 10% for the Host.
 */
async function insertQuote(title: string, days: number): Promise<string> {
  const [q] = await sql(
    `insert into public.quotes (conversation_id, listing_id, client_user_id, host_user_id, status, title, starts_at, ends_at,
       price_cents, client_fee_cents, client_total_cents, platform_fee_cents, host_net_cents, applied_client_bps, applied_platform_bps,
       validity_days, valid_until, sent_at)
     values ($1, $2, $3, $4, 'sent', $5, ($6::date + time '10:00') at time zone 'America/New_York',
       ($6::date + time '14:00') at time zone 'America/New_York', 60000, 3000, 63000, 6000, 54000, 500, 1000, 7, now() + interval '2 days', now())
     returning id`,
    [conversationId, listingId, clientId, hostId, title, miamiDate(days)],
  );
  await sql(`insert into public.messages (conversation_id, sender_user_id, body, quote_id) values ($1, $2, '', $3)`, [conversationId, hostId, q!.id]);
  return q!.id;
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
  // By listing too: a slow booking may commit its quote after the last test gave up.
  // Accepting creates a contract (N8): it goes first, with its PDF.
  await removeContracts(sql, listingId);
  const quotes = (await sql('select id from public.quotes where conversation_id = $1 or listing_id = $2', [conversationId, listingId])).map((r) => r.id);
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
    await sql(`select id from public.notifications where user_id = any($1) and (kind like 'quote-%' or kind like 'counter-%' or kind like 'booking-request-%' or kind like 'contract-%' or kind = 'instant-booking') and created_at >= $2`, [[hostId, clientId], startedAt])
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

  test('cliente2 contraoferta y host1 la acepta, sin recargar', async ({ browser }) => {
    test.setTimeout(180_000); // two browsers
    const COUNTERED = `Videoclip ${stamp}`;
    await insertQuote(COUNTERED, 7);
    const client = await openAs(browser, 'cliente2');
    const host = await openAs(browser, 'host1');
    try {
      const original = client.getByRole('article', { name: COUNTERED });
      await client.waitForLoadState('networkidle');
      await original.getByRole('button', { name: 'Contraofertar' }).click();
      await original.getByLabel('Precio que propones (USD)').fill('500');
      await expect(original.getByText(/Pagarías .*525/)).toBeVisible(); // $500 + 5%
      await original.getByLabel('Nota para el Host (opcional)').fill('Nuestro presupuesto es de $500.');
      await original.getByRole('button', { name: 'Enviar contraoferta' }).click();

      // The counter-offer is a new card, linked to the quote, on both sides.
      const counterOf = (page: Page) => page.getByRole('article', { name: COUNTERED }).filter({ hasText: 'Responde a la cotización' });
      await expect(counterOf(client)).toBeVisible({ timeout: 30_000 });
      // The quote's badge (its header says "Cotización formal").
      await expect(original.first().getByText('Contraoferta', { exact: true })).toBeVisible();
      const hostCounter = counterOf(host);
      await expect(hostCounter).toBeVisible({ timeout: 15_000 });
      await expect(hostCounter.getByText('Nuestro presupuesto es de $500.')).toBeVisible();
      await expect(hostCounter.getByText('Recibes')).toBeVisible();
      await expect(hostCounter).toContainText('450'); // $500 − 10%
      // host1 has it open: cliente2 sees "Vista" without reloading.
      await expect(counterOf(client).getByText('Vista', { exact: true })).toBeVisible({ timeout: 15_000 });

      await host.waitForLoadState('networkidle');
      await hostCounter.getByRole('button', { name: 'Aceptar contraoferta' }).click();
      await hostCounter.getByRole('button', { name: 'Sí, aceptar' }).click();
      await expect(hostCounter.getByText('Aceptada', { exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(counterOf(client).getByText('Aceptada', { exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(counterOf(client)).toContainText('525');
    } finally {
      await client.context().close();
      await host.context().close();
    }
  });

  test('cliente2 rechaza una con motivo y acepta otra; host1 lo ve sin recargar', async ({ browser }) => {
    test.setTimeout(180_000); // two browsers
    const REJECTED = `Sesión de moda ${stamp}`;
    const ACCEPTED = `Entrevista ${stamp}`;
    await insertQuote(REJECTED, 9);
    await insertQuote(ACCEPTED, 11);
    const client = await openAs(browser, 'cliente2');
    const host = await openAs(browser, 'host1');
    try {
      await client.waitForLoadState('networkidle');
      const rejected = client.getByRole('article', { name: REJECTED });
      await rejected.getByRole('button', { name: 'Rechazar' }).click();
      await rejected.getByLabel('Motivo (opcional)').selectOption({ label: 'Las fechas o el horario' });
      await rejected.getByLabel('Nota para el Host (opcional)').fill('Al final rodamos en enero.');
      await rejected.getByRole('button', { name: 'Rechazar cotización' }).click();
      await expect(rejected.getByText('Rechazada', { exact: true })).toBeVisible({ timeout: 30_000 });
      const hostRejected = host.getByRole('article', { name: REJECTED });
      await expect(hostRejected.getByText('Rechazada', { exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(hostRejected.getByText('Motivo: las fechas o el horario')).toBeVisible();
      await expect(hostRejected.getByText('Al final rodamos en enero.')).toBeVisible();

      const accepted = client.getByRole('article', { name: ACCEPTED });
      await accepted.getByRole('button', { name: 'Aceptar' }).click();
      await expect(accepted.getByText(/pagas .*630.* con Pago Protegido/)).toBeVisible();
      await accepted.getByRole('button', { name: 'Sí, aceptar' }).click();
      await expect(accepted.getByText('Aceptada', { exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(accepted.getByRole('button', { name: 'Contraofertar' })).toHaveCount(0);
      await expect(host.getByRole('article', { name: ACCEPTED }).getByText('Aceptada', { exact: true })).toBeVisible({ timeout: 15_000 });
      await expect(host.getByRole('article', { name: ACCEPTED }).getByRole('button', { name: 'Retirar' })).toHaveCount(0);
    } finally {
      await client.context().close();
      await host.context().close();
    }
  });

  test.describe('host1 en sus avisos', () => {
    test.use({ storageState: authFile('host1') });
    test('ve la contraoferta, el rechazo con su motivo y la aceptación', async ({ page }) => {
      await page.goto('/es/notifications');
      await expect(page.getByText('Recibiste una contraoferta').first()).toBeVisible();
      await expect(page.getByText(new RegExp(`El Cliente rechazó "Sesión de moda ${stamp}"\\. Motivo: las fechas o el horario\\.`))).toBeVisible();
      await expect(page.getByText(`El Cliente aceptó "Entrevista ${stamp}". Revisa y firma el contrato en las próximas 12 horas; después el Cliente firma y paga.`)).toBeVisible();
    });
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

  test.describe('cliente2 en teléfono', () => {
    test.use({ storageState: authFile('cliente2'), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    test('la contraoferta y el rechazo se abren dentro de la tarjeta sin desplazarse de lado', async ({ page }) => {
      const PHONE = `Teléfono ${stamp}`;
      await insertQuote(PHONE, 13);
      await page.goto(`/es/account/messages/${conversationId}`);
      const card = page.getByRole('article', { name: PHONE });
      await expect(card.getByRole('button', { name: 'Contraofertar' })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await card.getByRole('button', { name: 'Contraofertar' }).click();
      await expect(card.getByLabel('Precio que propones (USD)')).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);
      await card.getByRole('button', { name: 'Cancelar' }).click();
      await card.getByRole('button', { name: 'Rechazar' }).click();
      await expect(card.getByLabel('Motivo (opcional)')).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);
    });
  });

  test.describe('Reserva Inmediata (7c)', () => {
    test.use({ storageState: authFile('cliente2') });
    test('cliente2 reserva desde la ficha, la ve Aceptada en el chat y en Mis cotizaciones, y la marca favorita', async ({ page }) => {
      test.setTimeout(120_000); // booking, chat, panel and two filters against dev
      await sql('update public.listings set instant_book = true where id = $1', [listingId]);
      // Before 10 days ahead it stays a normal request.
      await page.goto(`/es/listings/${listingId}?date=${miamiDate(5)}`);
      await expect(page.getByRole('form', { name: 'Solicitar una cotización' })).toBeVisible();
      await expect(page.getByText(/Reserva Inmediata desde el/)).toBeVisible();

      await page.goto(`/es/listings/${listingId}?date=${miamiDate(16)}`);
      const form = page.getByRole('form', { name: 'Reserva Inmediata' });
      await expect(form).toBeVisible();
      await page.waitForLoadState('networkidle');
      // 3 h × $150 = $450, plus 5% of Pago Protegido.
      await expect(form.getByText('$472.50')).toBeVisible();
      await form.getByLabel('Personas').fill('4');
      await form.getByRole('button', { name: 'Reservar ahora' }).click();

      await expect(page).toHaveURL(new RegExp(`/es/account/messages/${conversationId}$`), { timeout: 30_000 });
      const card = page.getByRole('article', { name: LISTING });
      await expect(card.getByText('Aceptada')).toBeVisible();
      await expect(card.getByText('$472.50')).toBeVisible();

      await page.goto('/es/account/quotes');
      await expect(page.locator('h1')).toHaveText('Mis cotizaciones');
      await page.getByRole('link', { name: /^Aceptadas/ }).click();
      await expect(page).toHaveURL(/\/es\/account\/quotes\?f=accepted$/);
      const row = page.getByRole('article', { name: LISTING });
      await expect(row.getByText('Aceptada')).toBeVisible();
      await expect(row.getByText('Total $472.50')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await row.getByRole('button', { name: 'Favorita' }).click();
      await expect(row.getByRole('button', { name: 'Favorita' })).toHaveAttribute('aria-pressed', 'true');
      await page.getByRole('link', { name: /^Favoritas/ }).click();
      await expect(page).toHaveURL(/\/es\/account\/quotes\?f=favorites$/, { timeout: 30_000 });
      await expect(page.getByRole('article', { name: LISTING })).toBeVisible();
      await expect(page.getByRole('article')).toHaveCount(1);
    });
  });

  test.describe('host1 y la Reserva Inmediata', () => {
    test.use({ storageState: authFile('host1') });
    test('ve el aviso y la fila en Cotizaciones con lo que recibe', async ({ page }) => {
      await page.goto('/es/notifications');
      await expect(page.getByText(new RegExp(`"${LISTING}" quedó reservada a tu precio`))).toBeVisible();
      await page.goto('/es/host/quotes?f=accepted');
      await expect(page.locator('h1')).toHaveText('Cotizaciones');
      await expect(page.getByRole('link', { name: /^Favoritas/ })).toHaveCount(0);
      const row = page.getByRole('article', { name: LISTING });
      await expect(row.getByText('Aceptada')).toBeVisible();
      // The rate depends on the pair (cliente2 came from host1's link): only the price is fixed here.
      await expect(row.getByText(/^Recibes \$[\d.,]+ de \$450\.00$/)).toBeVisible();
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
