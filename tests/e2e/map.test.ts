import { expect, test } from '@playwright/test';

try {
  process.loadEnvFile('.env.local');
} catch {
  // env provided externally
}

// Needs the public Mapbox token of .env.local and network access to Mapbox.
test.describe('mapa de área aproximada (vista previa de desarrollo)', () => {
  test.skip(!process.env.NEXT_PUBLIC_MAPBOX_TOKEN, 'sin NEXT_PUBLIC_MAPBOX_TOKEN');

  test('carga el mapa de Mapbox, sin errores de token y sin desplazamiento lateral', async ({ page }) => {
    const mapboxErrors: string[] = [];
    page.on('response', (res) => {
      if (res.url().includes('api.mapbox.com') && res.status() >= 400) mapboxErrors.push(String(res.status()));
    });

    await page.goto('/es/dev/map');
    const map = page.getByRole('img', { name: 'Área aproximada en Miami Beach' });
    await expect(map).toBeVisible({ timeout: 30_000 });
    await expect(map.locator('canvas.mapboxgl-canvas')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(2_000);

    expect(mapboxErrors).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });
});
