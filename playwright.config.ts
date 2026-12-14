import { defineConfig, devices } from '@playwright/test';

// How the e2e run (tests/e2e/README.md):
// - By default against the compiled app (next build + next start): no on-demand compiling, so
//   pages answer in milliseconds and timeouts stop failing. Port 3000, the one the public Mapbox
//   token allows; stop `npm run dev` first (Playwright refuses a busy port).
// - E2E_SERVER=start skips the build (reuses the last one); E2E_SERVER=dev uses `npm run dev`
//   and reuses one already running (slower, for iterating on a test).
// - Login once per seed user (auth.setup.ts → storageState).
// - Flows run on desktop; the phone project runs only responsive.test.ts (layout of every screen).
// Use `npm run test:e2e:pr` to run only what a change touches (scripts/e2e.mjs).
const server = process.env.E2E_SERVER ?? 'build';
const command = server === 'dev' ? 'npm run dev' : server === 'start' ? 'npm run start' : 'npm run build && npm run start';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: server === 'dev' ? 120_000 : 45_000,
  expect: { timeout: server === 'dev' ? 30_000 : 10_000 },
  fullyParallel: false,
  use: {
    baseURL: 'http://localhost:3000',
    trace: 'retain-on-failure',
  },
  webServer: {
    command,
    url: 'http://localhost:3000/es',
    reuseExistingServer: server === 'dev',
    timeout: server === 'build' ? 300_000 : 120_000,
  },
  projects: [
    // hosts.setup.ts verifies the identity of host1 and fundador1 for the run; the teardown
    // project restores it after every project that depends on setup has finished.
    { name: 'setup', testMatch: /\.setup\.ts/, teardown: 'teardown', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
    { name: 'teardown', testMatch: /\.teardown\.ts/ },
    {
      name: 'escritorio',
      testIgnore: [/responsive\.test\.ts/, /\.setup\.ts/, /\.teardown\.ts/],
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    },
    {
      name: 'telefono',
      testMatch: /responsive\.test\.ts/,
      dependencies: ['setup'],
      use: { ...devices['Pixel 7'], channel: 'chrome' },
    },
  ],
});
