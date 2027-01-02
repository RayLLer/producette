import { expect, test, type Browser, type Page } from '@playwright/test';
import { Client } from 'pg';
import Stripe from 'stripe';
import { authFile, hasSeed, removeContracts, scrollsSideways, seedEmail } from './support';

// Contracts (N8 part 8a), end to end: cliente1 accepts a quote of fundador1 in the chat and the
// card shows its contract; once the PDF is ready, fundador1 opens it from the card, signs with
// their full name, and cliente1 sees their turn without reloading. Only the two parties get the
// PDF. Then the contract page on a phone, and fundador1 turning on Reserva Inmediata in their
// listing, which asks them to accept the contract template first. This pair (cliente1 ↔
// fundador1) is used only here. The listing, the conversation and the quote are written in the
// database (the quote form is tested in quotes.test.ts); fundador1 is verified by hosts.setup.ts
// and gets an identity check (signatures need one) and an active payout account here. Everything
// is removed at the end, PDFs included. Then cliente1, on a phone, signs and pays with Stripe's test
// card in the Payment Element; the test plays Stripe's webhook (a signed payment_intent.succeeded
// to /api/webhooks/stripe, as `stripe listen` would) and the page turns paid without reloading.
test.describe.configure({ mode: 'serial' });

const stamp = Date.now();
const LISTING = `E2E Contratos ${stamp}`;
const QUOTE = `Rodaje de un videoclip ${stamp}`;
const STRIPE_ACCOUNT = 'acct_e2e_contracts';
const SIGNER = 'Fernanda Fundadora';
let listingId = '';
let hostId = '';
let clientId = '';
let conversationId = '';
let identityId = '';
let clientIdentityId = '';
const WEBHOOK_EVENT = `evt_e2e_contracts_${stamp}`;
let contractId = '';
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

/** The calendar date in Miami `days` days from now (YYYY-MM-DD). */
function miamiDate(days: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(Date.now() + days * 86_400_000));
}

/** Opens the conversation as a seed user and waits until its Realtime channel listens. */
async function openAs(browser: Browser, user: 'cliente1' | 'fundador1'): Promise<Page> {
  const context = await browser.newContext({ storageState: authFile(user) });
  const page = await context.newPage();
  await page.goto(user === 'cliente1' ? `/es/account/messages/${conversationId}` : `/es/host/messages/${conversationId}`);
  await expect(page.locator('[data-realtime="on"]')).toBeVisible({ timeout: 30_000 });
  return page;
}

test.beforeAll(async () => {
  if (!hasSeed || !process.env.DATABASE_URL) return;
  hostId = (await sql('select id from auth.users where email = $1', [seedEmail('fundador1')]))[0].id;
  clientId = (await sql('select id from auth.users where email = $1', [seedEmail('cliente1')]))[0].id;
  const [listing] = await sql(
    `insert into public.listings (host_user_id, kind, type_key, status, primary_locale, title_es, description_es, hourly_price_cents,
       min_hours, capacity, zone_key, approx_lat, approx_lng, published_at)
     values ($1, 'location', 'loft-o-estudio', 'published', 'es', $2, 'Loft para la prueba de contratos.', 15000, 3, 20, 'wynwood', 25.801, -80.2, now())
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
  const [check] = await sql(`insert into public.identity_verifications (user_id, status, verified_at) values ($1, 'verified', now()) returning id`, [hostId]);
  identityId = check!.id;
  const [conv] = await sql(
    `insert into public.conversations (client_user_id, host_user_id) values ($1, $2)
     on conflict (client_user_id, host_user_id) do update set last_activity_at = now() returning id`,
    [clientId, hostId],
  );
  conversationId = conv!.id;
  // A quote of fundador1 at 10:00–14:00 (Miami) in 8 days, with its card in the chat: $600.
  const [q] = await sql(
    `insert into public.quotes (conversation_id, listing_id, client_user_id, host_user_id, status, title, starts_at, ends_at,
       price_cents, client_fee_cents, client_total_cents, platform_fee_cents, host_net_cents, applied_client_bps, applied_platform_bps,
       validity_days, valid_until, sent_at)
     values ($1, $2, $3, $4, 'sent', $5, ($6::date + time '10:00') at time zone 'America/New_York',
       ($6::date + time '14:00') at time zone 'America/New_York', 60000, 3000, 63000, 4800, 55200, 500, 800, 7, now() + interval '2 days', now())
     returning id`,
    [conversationId, listingId, clientId, hostId, QUOTE, miamiDate(8)],
  );
  await sql(`insert into public.messages (conversation_id, sender_user_id, body, quote_id) values ($1, $2, '', $3)`, [conversationId, hostId, q!.id]);
});

test.afterAll(async () => {
  if (!listingId) return;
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
  await sql('delete from public.listing_revisions where listing_id = $1', [listingId]).catch(() => undefined);
  await sql('delete from public.listings where id = $1', [listingId]);
  await sql('delete from public.instant_book_consents where host_user_id = $1 and accepted_at >= $2', [hostId, startedAt]);
  if (identityId) await sql('delete from public.identity_verifications where id = $1', [identityId]);
  if (clientIdentityId) await sql('delete from public.identity_verifications where id = $1', [clientIdentityId]);
  await sql('delete from public.stripe_events where id = $1', [WEBHOOK_EVENT]);
  if (createdStripeRow) await sql('delete from public.host_stripe_accounts where user_id = $1 and stripe_account_id = $2', [hostId, STRIPE_ACCOUNT]);
  const notes = (
    await sql(`select id from public.notifications where user_id = any($1) and (kind like 'quote-%' or kind like 'contract-%') and created_at >= $2`, [
      [hostId, clientId],
      startedAt,
    ])
  ).map((r) => r.id);
  await sql('delete from public.email_outbox where dedupe_key = any($1)', [notes.map((n) => `notification/${n}`)]);
  await sql('delete from public.notifications where id = any($1)', [notes]);
});

test.describe('contrato y firma del Host', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');

  test('cliente1 acepta, fundador1 firma desde la tarjeta y cliente1 ve su turno sin recargar', async ({ browser }) => {
    test.setTimeout(180_000); // two browsers, a PDF and a signature against dev
    const client = await openAs(browser, 'cliente1');
    const host = await openAs(browser, 'fundador1');
    try {
      const clientCard = client.getByRole('article', { name: QUOTE });
      await client.waitForLoadState('networkidle');
      await clientCard.getByRole('button', { name: 'Aceptar' }).click();
      await clientCard.getByRole('button', { name: 'Sí, aceptar' }).click();
      await expect(clientCard.getByText('Aceptada', { exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(clientCard.getByText(/Esperando la firma del Host, hasta el/)).toBeVisible({ timeout: 15_000 });

      // The PDF is rendered after the response; the card updates by Realtime.
      const hostCard = host.getByRole('article', { name: QUOTE });
      await expect(hostCard.getByText(/Te toca firmar antes del/)).toBeVisible({ timeout: 30_000 });
      const signLink = hostCard.getByRole('link', { name: 'Firmar contrato' });
      await expect(signLink).toBeVisible({ timeout: 30_000 });
      await signLink.click();
      await expect(host).toHaveURL(/\/es\/contracts\/[0-9a-f-]{36}$/);
      contractId = host.url().split('/').pop()!;
      await expect(host.getByRole('heading', { level: 1 })).toHaveText('Contrato de reserva');
      await expect(host.getByText('Espera la firma del Host')).toBeVisible();
      // The Host sees their commission and net; never the exact address.
      await expect(host.getByText('Recibes')).toBeVisible();
      await expect(host.getByText('250 NW 23rd St')).toHaveCount(0);
      await expect(host.getByText(/Huella SHA-256/)).toBeVisible();

      await host.waitForLoadState('networkidle');
      const form = host.getByRole('form', { name: 'Firmar y aceptar' });
      await form.getByRole('button', { name: 'Firmar y aceptar' }).click();
      await expect(form.getByRole('alert')).toHaveText('Escribe tu nombre completo.');
      await form.getByLabel('Tu nombre completo').fill('Fernanda');
      await form.getByRole('button', { name: 'Firmar y aceptar' }).click();
      await expect(form.getByRole('alert')).toHaveText('Escribe tu nombre y tu apellido.');
      await form.getByLabel('Tu nombre completo').fill(SIGNER);
      await form.getByRole('button', { name: 'Firmar y aceptar' }).click();
      await expect(form.getByRole('alert')).toHaveText('Marca la casilla para confirmar que leíste el contrato.');
      await form.getByLabel('Leí el contrato y lo firmo electrónicamente.').check();
      await form.getByRole('button', { name: 'Firmar y aceptar' }).click();
      await expect(host.getByText('Espera al Cliente')).toBeVisible({ timeout: 30_000 });
      await expect(host.getByText(SIGNER)).toBeVisible();
      await expect(host.getByRole('form', { name: 'Firmar y aceptar' })).toHaveCount(0);

      // cliente1, still in the chat: their turn, without reloading.
      await expect(clientCard.getByText(/El Host firmó\. Te toca firmar y pagar antes del/)).toBeVisible({ timeout: 30_000 });
      await clientCard.getByRole('link', { name: 'Firmar y pagar' }).click();
      await expect(client).toHaveURL(new RegExp(`/es/contracts/${contractId}$`));
      await expect(client.getByText('Espera al Cliente')).toBeVisible();
      await expect(client.getByText('Total que pagas')).toBeVisible();
      await expect(client.getByText('Recibes')).toHaveCount(0);
      await expect(client.getByText(SIGNER)).toBeVisible();
      await expect(client.getByRole('button', { name: 'Firmar y aceptar' })).toHaveCount(0);
      // Without an identity check of their own, the Client is sent to verify it first.
      await expect(client.getByText('Para firmar necesitas verificar tu identidad. Hazlo antes de que venza tu plazo.')).toBeVisible();
      await expect(client.getByRole('form', { name: 'Firmar y pagar' })).toHaveCount(0);

      // The PDF: a short signed URL for the parties, nothing for anyone else.
      const pdf = await client.request.get(`/api/contracts/${contractId}`, { maxRedirects: 0 });
      expect(pdf.status()).toBe(302);
      expect(pdf.headers()['location']).toContain('/storage/v1/object/sign/contracts/');
      expect(pdf.headers()['cache-control']).toContain('no-store');
      const stranger = await browser.newContext({ storageState: authFile('cliente2') });
      try {
        expect((await stranger.request.get(`/api/contracts/${contractId}`, { maxRedirects: 0 })).status()).toBe(404);
        const page = await stranger.newPage();
        const response = await page.goto(`/es/contracts/${contractId}`);
        expect(response?.status()).toBe(404);
      } finally {
        await stranger.close();
      }
    } finally {
      await client.context().close();
      await host.context().close();
    }
  });

  test.describe('el Cliente firma y paga, en un teléfono', () => {
    test.use({ storageState: authFile('cliente1'), viewport: { width: 390, height: 844 } });
    test('con la tarjeta de prueba; el webhook marca la reserva pagada y repetido no cambia nada', async ({ page, request }) => {
      test.skip(!contractId, 'depende del contrato de la prueba anterior');
      test.setTimeout(180_000); // Stripe.js, a real PaymentIntent in the sandbox and Realtime
      const [check] = await sql(`insert into public.identity_verifications (user_id, status, verified_at) values ($1, 'verified', now()) returning id`, [clientId]);
      clientIdentityId = check!.id;

      await page.goto(`/es/contracts/${contractId}`);
      const form = page.getByRole('form', { name: 'Firmar y pagar' });
      await expect(form).toBeVisible();
      await expect(form.getByText(/Stripe guarda tu tarjeta de forma segura/)).toBeVisible();
      const submit = form.getByRole('button', { name: 'Firmar y pagar $630.00' });
      await expect(submit).toBeEnabled({ timeout: 30_000 }); // once the Payment Element is ready
      expect(await scrollsSideways(page)).toBe(false);

      await submit.click();
      await expect(form.getByRole('alert')).toHaveText('Escribe tu nombre completo.');
      await form.getByLabel('Tu nombre completo').fill('Carla Cliente');
      await form.getByLabel('Leí el contrato y lo firmo electrónicamente.').check();
      const card = page.frameLocator('[data-testid="payment-element"] iframe').first();
      await card.locator('input[name="number"]').fill('4242424242424242');
      await card.locator('input[name="expiry"]').fill('12 / 34');
      await card.locator('input[name="cvc"]').fill('123');
      const zip = card.locator('input[name="postalCode"]');
      if (await zip.isVisible()) await zip.fill('33127');
      await submit.click();
      await expect(page.getByText('Confirmando tu pago').first()).toBeVisible({ timeout: 60_000 });

      // The browser confirmed the charge; the contract waits for the webhook.
      const [payment] = await sql('select status, stripe_payment_intent_id from public.payments where contract_id = $1', [contractId]);
      expect(payment!.stripe_payment_intent_id).toMatch(/^pi_/);
      expect((await sql('select status from public.contracts where id = $1', [contractId]))[0]!.status).toBe('awaiting_payment');

      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
      const intent = await stripe.paymentIntents.retrieve(payment!.stripe_payment_intent_id as string);
      expect(intent.status).toBe('succeeded');
      const body = JSON.stringify({ id: WEBHOOK_EVENT, object: 'event', type: 'payment_intent.succeeded', data: { object: intent } });
      const send = () =>
        request.post('/api/webhooks/stripe', {
          data: body,
          headers: {
            'content-type': 'application/json',
            'stripe-signature': stripe.webhooks.generateTestHeaderString({ payload: body, secret: process.env.STRIPE_WEBHOOK_SECRET! }),
          },
        });
      expect((await send()).status()).toBe(200);

      // Paid, without reloading: the contracts trigger broadcasts the change.
      await expect(page.getByText('Firmado por ambos y pagado con Pago Protegido.')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText('Carla Cliente')).toBeVisible();
      await expect(page.getByRole('form', { name: 'Firmar y pagar' })).toHaveCount(0);

      // The same event again: answered, and nothing happens twice.
      expect((await send()).status()).toBe(200);
      const paid = await sql(
        `select (select status from public.quotes where id = c.quote_id) as quote,
           (select count(*)::int from public.notifications n where n.kind = 'contract-paid' and n.link = '/contracts/' || c.id) as notes
         from public.contracts c where c.id = $1`,
        [contractId],
      );
      expect(paid).toEqual([{ quote: 'converted', notes: 1 }]);
      expect(await scrollsSideways(page)).toBe(false);
    });
  });

  test.describe('en un teléfono', () => {
    test.use({ storageState: authFile('fundador1'), viewport: { width: 390, height: 844 } });
    test('la página del contrato cabe sin desplazarse de lado', async ({ page }) => {
      test.skip(!contractId, 'depende del contrato de la prueba anterior');
      await page.goto(`/es/contracts/${contractId}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Contrato de reserva');
      await expect(page.getByRole('link', { name: 'Descargar PDF' })).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);
    });
  });

  test.describe('Reserva Inmediata en la publicación', () => {
    test.use({ storageState: authFile('fundador1') });
    test('activarla pide aceptar la plantilla del contrato con el nombre completo', async ({ page }) => {
      test.setTimeout(90_000);
      await sql('delete from public.instant_book_consents where host_user_id = $1 and accepted_at >= $2', [hostId, startedAt]);
      const hadConsent = (await sql('select 1 from public.instant_book_consents where host_user_id = $1', [hostId])).length > 0;
      test.skip(hadConsent, 'fundador1 ya aceptó la plantilla fuera de esta prueba');

      await page.goto(`/es/host/listings/${listingId}`);
      await page.waitForLoadState('networkidle');
      await page.getByRole('checkbox', { name: /^Reserva Inmediata/ }).check();
      const consent = page.getByRole('group', { name: 'Firma anticipada del contrato' });
      await expect(consent).toBeVisible();
      await expect(consent.getByRole('link', { name: 'plantilla del contrato' })).toHaveAttribute('href', '/es/legal/contract');
      await page.getByRole('button', { name: 'Guardar cambios' }).click();
      await expect(consent.getByRole('alert')).toHaveText(/Para activar Reserva Inmediata, escribe tu nombre completo/, { timeout: 30_000 });

      await consent.getByLabel('Tu nombre completo').fill(SIGNER);
      await consent.getByLabel(/Acepto la plantilla/).check();
      await page.getByRole('button', { name: 'Guardar cambios' }).click();
      await expect(page.getByRole('status').filter({ hasText: /^Guardado/ })).toBeVisible({ timeout: 30_000 });
      const rows = await sql('select signed_name from public.instant_book_consents where host_user_id = $1', [hostId]);
      expect(rows).toEqual([{ signed_name: SIGNER }]);

      // Accepted: the next visit doesn't ask again.
      await page.reload();
      await expect(page.getByRole('checkbox', { name: /^Reserva Inmediata/ })).toBeChecked();
      await expect(page.getByRole('group', { name: 'Firma anticipada del contrato' })).toHaveCount(0);

      // The template it links to, public and in the page's language.
      await page.goto('/es/legal/contract');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Contrato de reserva');
      await expect(page.getByText('Borrador provisional, pendiente de revisión legal.')).toBeVisible();
    });
  });
});
