import { expect, test } from '@playwright/test';

// Account pages in /es and /en (N1). They never send real email: sign-up only checks the
// password mismatch, and the login uses wrong credentials.
test.describe('páginas de cuenta con idioma', () => {
  test('las direcciones viejas /auth/* llevan a la página nueva con su idioma y su next', async ({ page, context }) => {
    await context.addCookies([{ name: 'NEXT_LOCALE', value: 'en', url: 'http://localhost:3000' }]);
    await page.goto('/auth/login?next=%2Fen%2Fpricing');
    await expect(page).toHaveURL(/\/en\/login\?next=%2Fen%2Fpricing$/);
    await expect(page.locator('h1')).toHaveText('Log in');
  });

  test('/auth/error lleva a la página de error traducida, sin mostrar texto de la URL', async ({ page }) => {
    await page.goto('/es/auth-error?reason=<script>alert(1)</script>');
    await expect(page.locator('h1')).toHaveText('No pudimos confirmar tu correo');
    await expect(page.getByText('Algo salió mal. Intenta iniciar sesión o pide un correo nuevo.')).toBeVisible();
  });

  test('un login incorrecto muestra el error en el idioma de la página', async ({ page }) => {
    await page.goto('/es/login');
    await page.waitForLoadState('networkidle');
    await page.locator('#email').fill('nadie-registrado@example.com');
    await page.locator('#password').fill('contraseña-incorrecta-123');
    await page.getByRole('button', { name: 'Entrar', exact: true }).click();
    await expect(page.getByText('El email o la contraseña no son correctos.')).toBeVisible({ timeout: 15_000 });
  });

  test('el registro avisa si las contraseñas no coinciden, sin crear nada', async ({ page }) => {
    await page.goto('/en/sign-up');
    await page.waitForLoadState('networkidle');
    await page.locator('#email').fill('nobody@example.com');
    await page.locator('#password').fill('one-password-123');
    await page.locator('#repeat-password').fill('another-password-123');
    await page.getByRole('button', { name: 'Sign up', exact: true }).click();
    await expect(page.getByText('The passwords do not match.')).toBeVisible();
  });

  test('recuperar contraseña y elegir una nueva sin sesión', async ({ page }) => {
    await page.goto('/es/forgot-password');
    await expect(page.locator('h1')).toHaveText('Recupera tu contraseña');
    await page.goto('/es/update-password');
    await expect(page).toHaveURL(/\/es\/forgot-password$/);
  });

  for (const path of ['/es/login', '/en/sign-up', '/es/forgot-password']) {
    test(`${path} sin desplazamiento lateral`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow).toBe(false);
    });
  }
});
