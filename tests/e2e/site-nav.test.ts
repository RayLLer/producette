import { expect, test } from '@playwright/test';
import { hasSeed, loginThroughForm } from './support';

// Top bar, footer and the informative pages. Layout and the phone "Menú": responsive.test.ts.
test.describe('barra, pie y páginas informativas (sin sesión)', () => {
  test('el cambio de idioma conserva la página y los parámetros', async ({ page }) => {
    await page.goto('/es/how-it-works?for=host');
    await page.waitForLoadState('networkidle');
    await page.getByRole('link', { name: 'Idioma: English' }).click();
    await expect(page).toHaveURL(/\/en\/how-it-works\?for=host$/);
    await expect(page.locator('h1')).toHaveText('One place to request, sign and pay');
  });

  test('la calculadora usa la tasa vigente y el formato de dólares de Miami', async ({ page }) => {
    await page.goto('/es/pricing');
    await page.waitForLoadState('networkidle');
    await page.getByLabel('Precio de la reserva (USD)').fill('10000');
    await expect(page.getByText('$10,500.00')).toBeVisible();
  });

  test('las preguntas frecuentes se abren', async ({ page }) => {
    await page.goto('/es/how-it-works');
    await page.getByText('¿Qué es el Pago Protegido?').click();
    await expect(page.getByText(/Producette cobra al cliente al firmar/)).toBeVisible();
  });
});

test.describe('barra con sesión', () => {
  test.skip(!hasSeed, 'sin usuarios del seed');

  // Logs in through the form on purpose: signing out ends THIS session, and the saved sessions
  // of auth.setup.ts must stay valid for the other tests.
  test('selector Cliente | Host, menú de cuenta y cerrar sesión', async ({ page }) => {
    await loginThroughForm(page, 'cliente1');
    await page.goto('/es/pricing');
    await page.waitForLoadState('networkidle');
    const modes = page.getByRole('group', { name: 'Cambiar de modo' });
    await expect(modes.getByRole('button', { name: 'Cliente' })).toHaveAttribute('aria-pressed', 'true');
    // Without a Host profile, "Host" explains how to become one.
    await modes.getByRole('link', { name: 'Host' }).click();
    await expect(page).toHaveURL(/\/es\/become-a-host$/);
    await expect(page.getByRole('button', { name: 'Activar Modo Host' })).toBeEnabled(); // not clicked: it would make cliente a Host

    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Menú de cuenta' }).click();
    await expect(page.getByText('Modo Cliente')).toBeVisible();
    await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click();
    await expect(page).toHaveURL(/\/es$/);
    await expect(page.getByRole('link', { name: 'Entrar' })).toBeVisible();
  });
});
