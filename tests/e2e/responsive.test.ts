import { expect, test, type Page } from '@playwright/test';
import { Client } from 'pg';
import { authFile, hasSeed, scrollsSideways, seedEmail, type SeedUser } from './support';

// Layout of every screen (project "telefono", Pixel 7). Each page is checked at the phone width
// of the device, at tablet (768 px) and at desktop (1280 px): it renders its h1 and never
// scrolls sideways (CLAUDE.md → Interfaz). Also the controls that only exist on a phone.
// The flows themselves run once, on desktop, in the other specs.
const WIDTHS = [null, 768, 1280] as const; // null = the device's own size

async function checkLayout(page: Page, path: string) {
  for (const width of WIDTHS) {
    if (width) await page.setViewportSize({ width, height: 900 });
    await page.goto(path);
    await expect(page.locator('h1').first(), `${path} @ ${width ?? 'teléfono'}`).toBeVisible();
    expect(await scrollsSideways(page), `${path} @ ${width ?? 'teléfono'} se desplaza de lado`).toBe(false);
  }
}

const PUBLIC = [
  '/es',
  '/en',
  '/es/how-it-works',
  '/en/how-it-works?for=host',
  '/en/pricing',
  '/es/explore',
  '/en/explore?kind=service&date=2027-01-15&busy=1',
  '/es/miami/lofts-y-estudios',
  '/en/miami/catering?view=map',
  '/es/become-a-host',
  '/es/login',
  '/en/sign-up',
  '/es/forgot-password',
  '/es/legal/terms',
  '/en/legal/privacy',
];

test.describe('sin sesión', () => {
  for (const path of PUBLIC) {
    test(`${path}`, async ({ page }) => {
      await checkLayout(page, path);
    });
  }

  test('en teléfono los enlaces y la entrada están en "Menú"', async ({ page }) => {
    await page.goto('/es/pricing');
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Menú' }).click();
    await expect(page.getByRole('menuitem', { name: 'Cómo funciona' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Entrar' })).toBeVisible();
  });
});

const SIGNED_IN: Record<string, { user: SeedUser; paths: string[] }> = {
  cliente: { user: 'cliente2', paths: ['/es/account', '/es/account/requests', '/es/account/quotes', '/es/account/messages', '/es/account/profile', '/es/account/verification', '/es/notifications'] },
  host: { user: 'fundador1', paths: ['/es/host', '/es/host/listings', '/es/host/listings?tab=service', '/es/host/listings/new', '/es/host/calendar', '/es/host/profile', '/es/host/requests', '/es/host/quotes', '/es/host/messages'] },
  panel: { user: 'finanzas1', paths: ['/admin', '/admin/review', '/admin/reports', '/admin/catalog'] },
  admin: { user: 'admin1', paths: ['/admin/catalog'] },
};

for (const [name, { user, paths }] of Object.entries(SIGNED_IN)) {
  test.describe(`con sesión: ${name}`, () => {
    test.skip(!hasSeed, 'sin usuarios del seed');
    test.use({ storageState: authFile(user) });
    for (const path of paths) {
      test(`${path}`, async ({ page }) => {
        await checkLayout(page, path);
      });
    }
  });
}

test.describe('con sesión: controles de teléfono', () => {
  test.skip(!hasSeed, 'sin usuarios del seed');

  test.describe('cliente', () => {
    test.use({ storageState: authFile('cliente2') });
    test('el selector de modo está dentro del menú de cuenta', async ({ page }) => {
      await page.goto('/es/pricing');
      await page.waitForLoadState('networkidle');
      await expect(page.getByRole('group', { name: 'Cambiar de modo' })).toBeHidden();
      await page.getByRole('button', { name: 'Menú de cuenta' }).click();
      await expect(page.getByRole('menuitem', { name: 'Activar Modo Host' })).toBeVisible();
    });
  });

  test.describe('host', () => {
    test.use({ storageState: authFile('fundador1') });
    test('el menú de cuenta ofrece cambiar de modo', async ({ page }) => {
      await page.goto('/es/pricing');
      await page.waitForLoadState('networkidle');
      await page.getByRole('button', { name: 'Menú de cuenta' }).click();
      await expect(page.getByRole('menuitem', { name: /^Cambiar a Modo (Host|Cliente)$/ })).toBeVisible();
    });
  });
});

// The listing form (the longest screen, with the map) needs a draft of its own.
test.describe('con sesión: formulario de una publicación', () => {
  test.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');
  test.use({ storageState: authFile('fundador1') });
  let listingId = '';

  test.beforeAll(async () => {
    const pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    const { rows } = await pg.query(
      `insert into public.listings (host_user_id, kind, type_key, primary_locale, title_es)
       select id, 'location', 'loft-o-estudio', 'es', 'E2E Responsive' from auth.users where email = $1
       returning id`,
      [seedEmail('fundador1')],
    );
    listingId = rows[0].id;
    await pg.end();
  });

  test.afterAll(async () => {
    const pg = new Client({ connectionString: process.env.DATABASE_URL });
    await pg.connect();
    await pg.query('delete from public.listing_weekly_hours where listing_id = $1', [listingId]);
    await pg.query('delete from public.listings where id = $1', [listingId]);
    await pg.end();
  });

  test('/es/host/listings/<id>', async ({ page }) => {
    await checkLayout(page, `/es/host/listings/${listingId}`);
  });
});
