import { expect, test } from '@playwright/test';
import { Client } from 'pg';
import { hasSeed, scrollsSideways, seedEmail } from './support';

// Public listing page and Explore (N5, parts 2a and 2b), without a session. The listing of
// fundador1 (open every day 09:00–17:00) is built in the database; fundador1 gets a verified
// identity for the run and it is restored at the end. Only this spec changes fundador1's identity
// (review.test.ts uses host1), which is why Explore lives here too.
const STAMP = Date.now();
const TITLE = `E2E Ficha ${STAMP}`;
const SLUG = `e2e-ficha-${STAMP}`;
const ADDRESS = '987 Hidden E2E Street, Miami';
let listingId = '';
let draftId = '';
let hostId = '';
let savedVerifiedAt: string | null = null;
// A date a week ahead, in Miami, so its hours are never in the past.
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date(Date.now() + 7 * 86_400_000));

async function pg() {
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  return c;
}

test.beforeAll(async () => {
  if (!hasSeed || !process.env.DATABASE_URL) return;
  const c = await pg();
  hostId = (await c.query('select id from auth.users where email = $1', [seedEmail('fundador1')])).rows[0].id;
  savedVerifiedAt = (await c.query('select identity_verified_at from public.accounts where id = $1', [hostId])).rows[0].identity_verified_at;
  await c.query('update public.accounts set identity_verified_at = coalesce(identity_verified_at, now()) where id = $1', [hostId]);
  const insert = `insert into public.listings (host_user_id, kind, type_key, status, primary_locale, title_es, description_es, rules_es,
      hourly_price_cents, min_hours, zone_key, approx_lat, approx_lng, published_at)
    values ($1, 'location', 'loft-o-estudio', $2, 'es', $3, 'Loft luminoso para pruebas de punta a punta.', 'Sin fiestas.', 15000, 3,
      'wynwood', 25.80, -80.20, now()) returning id`;
  listingId = (await c.query(insert, [hostId, 'published', TITLE])).rows[0].id;
  draftId = (await c.query(insert, [hostId, 'draft', `${TITLE} borrador`])).rows[0].id;
  await c.query('insert into public.listing_locations (listing_id, address, lat, lng) values ($1, $2, 25.8005, -80.1994)', [listingId, ADDRESS]);
  for (let weekday = 1; weekday <= 7; weekday++) {
    await c.query('insert into public.listing_weekly_hours (listing_id, weekday, start_minute, duration_minutes) values ($1, $2, 540, 480)', [listingId, weekday]);
  }
  await c.end();
});

test.afterAll(async () => {
  if (!hostId) return;
  const c = await pg();
  const ids = [listingId, draftId].filter(Boolean);
  for (const table of ['listing_weekly_hours', 'listing_locations']) {
    await c.query(`delete from public.${table} where listing_id = any($1)`, [ids]);
  }
  await c.query('delete from public.listings where id = any($1)', [ids]);
  await c.query('update public.accounts set identity_verified_at = $1 where id = $2', [savedVerifiedAt, hostId]);
  await c.end();
});

test.describe('ficha pública', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');

  test('un visitante ve la ficha, las tarifas y el área aproximada, nunca la dirección', async ({ page }) => {
    // A link with only the id moves for good (308) to the readable URL.
    const response = await page.goto(`/es/listings/${listingId}`);
    await expect(page).toHaveURL(new RegExp(`/es/listings/${SLUG}-${listingId}$`));
    expect((await response?.request().redirectedFrom()?.response())?.status()).toBe(308);
    await expect(page.locator('h1')).toHaveText(TITLE);
    await expect(page.getByText('Identidad verificada')).toBeVisible();
    await expect(page.getByRole('row', { name: /Por hora/ })).toContainText('$150 / hora');
    await expect(page.getByRole('row', { name: /Por hora/ })).toContainText('mínimo 3 horas');
    await expect(page.getByText(/de Pago Protegido/).first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Reglas de la casa' })).toBeVisible();
    await expect(page.getByText('Wynwood, Miami. La dirección exacta se muestra después del pago')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ver el área en el mapa' })).toBeVisible();
    expect(await page.content()).not.toContain('Hidden E2E Street');
  });

  test('en inglés avisa que el texto solo está en español', async ({ page }) => {
    await page.goto(`/en/listings/${listingId}`);
    await expect(page.locator('h1')).toHaveText(TITLE);
    await expect(page.getByText('Only available in Spanish')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Rates' })).toBeVisible();
  });

  test('el calendario muestra las horas libres del día elegido', async ({ page }) => {
    await page.goto(`/es/listings/${listingId}?date=${day}`);
    const aside = page.getByRole('complementary');
    await expect(aside.locator('a[aria-current="date"]')).toHaveAccessibleName(/con horas libres/);
    await expect(aside.getByRole('listitem')).toHaveCount(1); // 09:00 to 17:00
    // Another free day: the URL and the selected day change.
    const next = aside.getByRole('link', { name: /con horas libres/ }).filter({ hasNot: page.locator('[aria-current]') }).last();
    await next.click();
    await expect(page).toHaveURL(/\?date=\d{4}-\d{2}-\d{2}$/);
    await expect(page).not.toHaveURL(new RegExp(`date=${day}$`));
  });

  test('un borrador no existe para el público', async ({ page }) => {
    const response = await page.goto(`/es/listings/${draftId}`);
    expect(response?.status()).toBe(404);
  });

  test('se ve bien en teléfono, tableta y escritorio', async ({ page }) => {
    for (const width of [412, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/es/listings/${listingId}`);
      await expect(page.locator('h1'), `@ ${width}`).toBeVisible();
      expect(await scrollsSideways(page), `@ ${width} se desplaza de lado`).toBe(false);
    }
  });
});

test.describe('explorar', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');

  test('desde el menú, buscar por texto lleva a la tarjeta y la tarjeta a la ficha', async ({ page }) => {
    await page.goto('/es');
    await page.getByRole('banner').getByRole('link', { name: 'Explorar' }).click();
    await expect(page).toHaveURL(/\/es\/explore$/);
    await expect(page.locator('h1')).toHaveText('Explorar');

    await page.getByLabel('Qué buscas').fill(String(STAMP));
    await page.getByRole('button', { name: 'Buscar' }).click();
    await expect(page.getByRole('heading', { name: '1 resultado' })).toBeVisible();
    const card = page.getByRole('article').filter({ hasText: TITLE });
    await expect(card).toContainText('$150 / hora');
    await expect(card).toContainText('Wynwood');
    await card.getByRole('link', { name: TITLE }).click();
    await expect(page).toHaveURL(new RegExp(`/es/listings/${SLUG}-${listingId}`));
    await expect(page.locator('h1')).toHaveText(TITLE);
  });

  test('los filtros se ven como etiquetas y se quitan con un toque', async ({ page }) => {
    await page.goto(`/es/explore?q=${STAMP}&zone=brickell`);
    await expect(page.getByRole('heading', { name: 'Sin resultados' })).toBeVisible();
    await page.getByRole('link', { name: 'Quitar filtro: Brickell' }).click();
    await expect(page.getByRole('heading', { name: '1 resultado' })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/es/explore\\?q=${STAMP}$`));
  });

  test('con fecha, la tarjeta dice que está libre y la ficha abre en ese día', async ({ page }) => {
    await page.goto(`/es/explore?q=${STAMP}&date=${day}`);
    const card = page.getByRole('article').filter({ hasText: TITLE });
    await expect(card).toContainText('Libre el');
    await card.getByRole('link', { name: TITLE }).click();
    await expect(page).toHaveURL(new RegExp(`date=${day}$`));
  });

  test('se ve bien en teléfono, tableta y escritorio', async ({ page }) => {
    for (const width of [412, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/es/explore?q=${STAMP}`);
      await expect(page.locator('h1'), `@ ${width}`).toBeVisible();
      expect(await scrollsSideways(page), `@ ${width} se desplaza de lado`).toBe(false);
    }
  });
});

test.describe('categorías y mapa', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');

  test('el tipo lleva a la página de su categoría, con su título y los filtros puestos', async ({ page }) => {
    await page.goto(`/es/explore?q=${STAMP}`);
    await page.getByRole('complementary').getByRole('link', { name: 'Loft o estudio' }).click();
    await expect(page).toHaveURL(new RegExp(`/es/miami/lofts-y-estudios\\?q=${STAMP}$`));
    await expect(page.locator('h1')).toHaveText('Lofts y estudios en Miami');
    await expect(page.getByRole('article').filter({ hasText: TITLE })).toBeVisible();

    // "Todos" goes back to Explore, keeping the search.
    await page.getByRole('complementary').getByRole('link', { name: 'Todos', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/es/explore\\?q=${STAMP}$`));
  });

  test('las URLs viejas o del otro idioma llevan a la de la categoría', async ({ page }) => {
    await page.goto(`/es/explore?type=loft-o-estudio&q=${STAMP}`);
    await expect(page).toHaveURL(new RegExp(`/es/miami/lofts-y-estudios\\?q=${STAMP}$`));
    await page.goto('/en/miami/lofts-y-estudios');
    await expect(page).toHaveURL(/\/en\/miami\/lofts-and-studios$/);
    await expect(page.locator('h1')).toHaveText('Lofts and studios in Miami');
    expect((await page.goto('/es/miami/no-existe'))?.status()).toBe(404);
  });

  test('la ficha enlaza a la página de su tipo', async ({ page }) => {
    await page.goto(`/es/listings/${SLUG}-${listingId}`);
    await page.getByRole('link', { name: 'Loft o estudio' }).click();
    await expect(page).toHaveURL(/\/es\/miami\/lofts-y-estudios$/);
  });

  test('la vista de mapa muestra el área de la locación y lleva a la ficha', async ({ page }) => {
    await page.goto(`/es/miami/lofts-y-estudios?q=${STAMP}`);
    await page.getByRole('link', { name: 'Mapa' }).click();
    await expect(page).toHaveURL(new RegExp(`/es/miami/lofts-y-estudios\\?q=${STAMP}&view=map$`));
    await expect(page.getByText('Cada círculo es el área aproximada')).toBeVisible();
    test.skip(!process.env.NEXT_PUBLIC_MAPBOX_TOKEN, 'sin NEXT_PUBLIC_MAPBOX_TOKEN');
    const map = page.getByRole('region', { name: 'Mapa con 1 locación' });
    await expect(map.locator('canvas.mapboxgl-canvas')).toBeVisible({ timeout: 30_000 });
    await map.getByRole('button', { name: `${TITLE} · $150` }).click();
    await map.getByRole('link', { name: 'Ver la publicación' }).click();
    await expect(page).toHaveURL(new RegExp(`/es/listings/${SLUG}-${listingId}$`));
  });
});

test.describe('perfil público del Host', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');

  test('desde la ficha se abre el perfil del Host, fuera de Google, con sus publicaciones', async ({ page }) => {
    await page.goto(`/es/listings/${SLUG}-${listingId}`);
    await page.getByRole('link', { name: 'Ver perfil del Host' }).click();
    await expect(page).toHaveURL(/\/es\/hosts\/[0-9a-f-]{36}$/);
    await expect(page.locator('h1')).toHaveText('Host F.');
    await expect(page.getByText('Identidad verificada').first()).toBeVisible();
    await expect(page.getByText('★ Host fundador')).toBeVisible();
    await expect(page.getByText('Sin cancelaciones en los últimos 6 meses.')).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.getByText(hostId)).toHaveCount(0);
    await page.getByRole('article').filter({ hasText: TITLE }).getByRole('link', { name: TITLE }).click();
    await expect(page).toHaveURL(new RegExp(`/es/listings/${SLUG}-${listingId}$`));
  });

  test('se ve bien en teléfono, tableta y escritorio', async ({ page }) => {
    await page.goto(`/es/listings/${SLUG}-${listingId}`);
    const href = await page.getByRole('link', { name: 'Ver perfil del Host' }).getAttribute('href');
    for (const width of [412, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(href!);
      await expect(page.locator('h1'), `@ ${width}`).toBeVisible();
      expect(await scrollsSideways(page), `@ ${width} se desplaza de lado`).toBe(false);
    }
  });
});

test.describe('landing con catálogo', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');

  test('la categoría de la publicación aparece con su número y lleva a su página', async ({ page }) => {
    await page.goto('/es');
    const tile = page.getByRole('link', { name: /Loft o estudio\s*\d+ espacios?/ });
    await expect(tile).toBeVisible();
    await tile.click();
    await expect(page).toHaveURL(/\/es\/miami\/lofts-y-estudios$/);
  });
});
