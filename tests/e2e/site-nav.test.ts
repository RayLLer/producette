import { expect, test } from '@playwright/test';

try {
  process.loadEnvFile('.env.local');
} catch {
  // env provided externally
}

function noHorizontalScroll(page: import('@playwright/test').Page) {
  return page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
}

test.describe('barra, pie y páginas informativas (sin sesión)', () => {
  for (const path of ['/es/how-it-works', '/en/pricing', '/es/become-a-host', '/en/how-it-works?for=host']) {
    test(`${path} se muestra sin desplazamiento lateral`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.locator('footer')).toBeVisible();
      expect(await noHorizontalScroll(page)).toBe(false);
    });
  }

  test('el cambio de idioma conserva la página y los parámetros', async ({ page }) => {
    await page.goto('/es/how-it-works?for=host');
    await page.waitForLoadState('networkidle'); // click once the page is interactive
    await page.getByRole('link', { name: 'Idioma: English' }).click();
    // The first visit to /en compiles the route in dev; allow more than the default 5 s.
    await expect(page).toHaveURL(/\/en\/how-it-works\?for=host$/, { timeout: 20_000 });
    await expect(page.locator('h1')).toHaveText('One place to request, sign and pay');
  });

  test('la calculadora usa la tasa vigente y el formato de dólares de Miami', async ({ page }) => {
    await page.goto('/es/pricing');
    await page.getByLabel('Precio de la reserva (USD)').fill('10000');
    await expect(page.getByText('$10,500.00')).toBeVisible();
  });

  test('las preguntas frecuentes se abren', async ({ page }) => {
    await page.goto('/es/how-it-works');
    await page.getByText('¿Qué es el Pago Protegido?').click();
    await expect(page.getByText(/Producette cobra al cliente al firmar/)).toBeVisible();
  });

  test('en teléfono los enlaces y la entrada están en "Menú"', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/es/pricing');
    await page.getByRole('button', { name: 'Menú' }).click();
    await expect(page.getByRole('menuitem', { name: 'Cómo funciona' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Entrar' })).toBeVisible();
  });
});

test.describe('barra con sesión', () => {
  test.skip(!process.env.SEED_EMAIL || !process.env.SEED_PASSWORD, 'sin usuarios del seed');

  test('selector Cliente | Host, menú de cuenta y cerrar sesión', async ({ page }, testInfo) => {
    test.setTimeout(120_000); // login + first compile of several pages in dev
    const phone = testInfo.project.name === 'telefono';
    const [local, domain] = process.env.SEED_EMAIL!.split('@');
    await page.goto('/es/login');
    // One seed user per project, so parallel runs never share a session.
    await page.locator('#email').fill(`${local}+${phone ? 'cliente2' : 'cliente1'}@${domain}`);
    await page.locator('#password').fill(process.env.SEED_PASSWORD!);
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    // Wait until the login finished and left /es/login (continue → onboarding or home).
    await page.waitForURL((url) => !url.pathname.endsWith('/login'), { timeout: 60_000 });

    await page.goto('/es/pricing');
    await page.waitForLoadState('networkidle');
    if (phone) {
      // Below 600 px the mode switch lives in the account menu.
      await page.getByRole('button', { name: 'Menú de cuenta' }).click();
      await page.getByRole('menuitem', { name: 'Activar Modo Host' }).click();
    } else {
      const modes = page.getByRole('group', { name: 'Cambiar de modo' });
      await expect(modes.getByRole('button', { name: 'Cliente' })).toHaveAttribute('aria-pressed', 'true');
      // Without a Host profile, "Host" explains how to become one.
      await modes.getByRole('link', { name: 'Host' }).click();
    }
    await expect(page).toHaveURL(/\/es\/become-a-host$/, { timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Activar Modo Host' })).toBeEnabled(); // not clicked: it would make cliente a Host

    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Menú de cuenta' }).click();
    await expect(page.getByText('Modo Cliente')).toBeVisible();
    await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
    // Logged out: the bar shows "Entrar" (inside "Menú" below 600 px).
    await expect(page).toHaveURL(/\/es$/, { timeout: 20_000 });
    const loggedOut = phone ? page.getByRole('button', { name: 'Menú' }) : page.getByRole('link', { name: 'Entrar' });
    await expect(loggedOut).toBeVisible({ timeout: 20_000 });
  });
});
