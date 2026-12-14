import { expect, test } from '@playwright/test';

// Home page: languages and SEO. Layout at each width lives in responsive.test.ts.
for (const locale of ['es', 'en'] as const) {
  test(`/${locale} tiene hreflang para es, en y x-default`, async ({ page }) => {
    await page.goto(`/${locale}`);
    const langs = await page.locator('link[hreflang]').evaluateAll((els) => els.map((el) => el.getAttribute('hreflang')));
    expect(langs).toEqual(expect.arrayContaining(['es', 'en', 'x-default']));
  });
}

test('la raíz / redirige a /es o /en', async ({ page }) => {
  const response = await page.goto('/');
  expect(new URL(page.url()).pathname).toMatch(/^\/(es|en)/);
  expect(response?.status()).toBeLessThan(400);
});

test.describe('landing', () => {
  test('buscar desde la portada lleva a Explorar con lo escrito', async ({ page }) => {
    await page.goto('/es');
    await expect(page.locator('h1')).toContainText('Ofrece tu trabajo.');
    await expect(page.getByText('de comisión al Host')).toBeVisible();
    await page.getByLabel('Qué necesitas').fill('rooftop');
    await page.getByRole('button', { name: 'Buscar' }).click();
    await expect(page).toHaveURL(/\/es\/explore\?q=rooftop/);
    await expect(page.getByLabel('Qué buscas')).toHaveValue('rooftop');
  });

  test('"Quiero ofrecer" lleva a Publica tu espacio', async ({ page }) => {
    await page.goto('/es');
    await page.waitForLoadState('networkidle');
    await page.getByRole('tab', { name: 'Quiero ofrecer' }).click();
    await page.getByRole('link', { name: /Tengo un espacio/ }).click();
    await expect(page).toHaveURL(/\/es\/become-a-host$/);
  });

  test('enlaza a cada categoría y muestra los testimonios de ejemplo fuera de producción', async ({ page }) => {
    await page.goto('/en');
    const links = page.getByRole('navigation', { name: 'All categories' });
    await links.getByRole('link', { name: 'Catering' }).click();
    await expect(page).toHaveURL(/\/en\/miami\/catering$/);

    await page.goto('/es');
    await expect(page.getByRole('heading', { name: 'Lo que dicen quienes ya reservaron' })).toBeVisible();
    await expect(page.getByText('Testimonios de ejemplo para diseñar: no aparecen en producción.')).toBeVisible();
  });
});
