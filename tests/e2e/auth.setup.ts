import { expect, test as setup } from '@playwright/test';
import { SEED_USERS, authFile, hasSeed, loginThroughForm } from './support';

// Logs in once per seed user and saves the session (cookies) in tests/e2e/.auth/, so the tests
// start already signed in instead of going through the login form every time. Runs before the
// other projects (playwright.config.ts → dependencies). The folder is in .gitignore.
for (const user of SEED_USERS) {
  setup(`sesión de ${user}`, async ({ page }) => {
    setup.skip(!hasSeed, 'sin usuarios del seed');
    setup.setTimeout(90_000);
    await loginThroughForm(page, user);
    await expect(page).not.toHaveURL(/\/onboarding/); // the seed accepted the legal versions
    await page.context().storageState({ path: authFile(user) });
  });
}
