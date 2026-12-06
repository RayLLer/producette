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
