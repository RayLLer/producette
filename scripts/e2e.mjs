// Runs the Playwright e2e tests (tests/e2e/README.md).
//
//   npm run test:e2e:pr            only what the branch touches + smoke (+ responsive if UI)
//   npm run test:e2e:pr -- --dry-run   print the selection and why, without running
//   npm run test:e2e               the whole suite
//   flags: --no-build (reuse the last `next build`), --dev (use `npm run dev`, slower),
//          --files=a,b (pretend these files changed: to check the selection)
//
// The selection compares the branch with main (merge base) plus uncommitted and new files.
// Shared pieces (proxy, layouts, auth, the bar, Playwright itself…) run the whole suite.
import { execSync, spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const all = args.includes('--all');
const dryRun = args.includes('--dry-run');
const server = args.includes('--dev') ? 'dev' : args.includes('--no-build') ? 'start' : 'build';
const filesArg = args.find((a) => a.startsWith('--files='));
const passThrough = args.filter((a) => !['--all', '--dry-run', '--dev', '--no-build'].includes(a) && a !== filesArg);

// Changes that can break any screen: run everything.
const FULL = [
  /^proxy\.ts$/,
  /^next\.config\.ts$/,
  /^app\/layout\.tsx$/,
  /^app\/\[locale\]\/layout\.tsx$/,
  /^app\/admin\/layout\.tsx$/,
  /^app\/globals\.css$/,
  /^components\/site\//,
  /^components\/ui\//,
  /^i18n\//,
  /^lib\/supabase\/(?!database\.types\.ts$)/, // the generated types change with every migration
  /^lib\/server\/(auth|onboarding|db\/index|site|request-locale)\.ts$/,
  /^lib\/(env|app-env)\.ts$/,
  /^playwright\.config\.ts$/,
  /^tests\/e2e\/(support|auth\.setup|hosts\.setup|hosts\.teardown)\.ts$/,
  /^scripts\/(e2e\.mjs|seed\.ts)$/,
  /^package(-lock)?\.json$/,
];

// Which spec covers which part of the app. A changed spec always runs itself.
const RULES = [
  [/^app\/\[locale\]\/\(public\)\/(page|how-it-works|pricing)/, ['homepage', 'site-nav']],
  [/^(app\/\[locale\]\/\(public\)\/page\.tsx|components\/landing\/|lib\/domain\/landing\.ts)/, ['homepage', 'public-listing']],
  [/^app\/\[locale\]\/\(public\)\/become-a-host\//, ['site-nav', 'host']],
  [/^app\/\[locale\]\/\(public\)\/legal\//, ['onboarding']],
  [/^components\/site\/fee-calculators/, ['site-nav']],
  [/^app\/\[locale\]\/\(auth\)\/sign-up\//, ['account-pages', 'referral']],
  [/^app\/\[locale\]\/\(auth\)\//, ['account-pages']],
  [/^(components\/auth\/|app\/auth\/|lib\/domain\/auth-errors)/, ['account-pages']],
  [/^app\/\[locale\]\/\(app\)\/onboarding\//, ['onboarding']],
  [/^app\/\[locale\]\/\(app\)\/account\/verification\//, ['identity']],
  [/^lib\/server\/identity\.ts$/, ['identity']],
  [/^app\/\[locale\]\/\(app\)\/account\//, ['account']],
  [/^lib\/(server|domain)\/profile\.ts$/, ['account']],
  [/^(app\/\[locale\]\/\(app\)\/notifications\/|lib\/server\/notifications\.ts|app\/api\/internal\/notification-test\/)/, ['notifications']],
  [/^app\/\[locale\]\/\(app\)\/host\/listings\//, ['listings']],
  [/^(lib\/server\/listings\.ts|lib\/domain\/listings\.ts|components\/map\/location-pin)/, ['listings']],
  [/^(lib\/server\/(photos|image-processing|supabase-admin)\.ts|lib\/domain\/photos\.ts)/, ['listings']],
  [/^app\/\[locale\]\/\(app\)\/host\/(?!listings\/)/, ['host', 'referral']],
  [/^(lib\/server\/host\.ts|lib\/domain\/host-payouts\.ts|app\/\[locale\]\/mode-actions\.ts)/, ['host']],
  [/^(app\/\[locale\]\/r\/|lib\/server\/referral\.ts|lib\/domain\/referral\.ts)/, ['referral']],
  [/^(app\/admin\/|lib\/server\/catalog\.ts|lib\/domain\/catalog\.ts)/, ['admin']],
  [/^(app\/admin\/review\/|lib\/server\/listing-review\.ts|app\/\[locale\]\/\(app\)\/host\/listings\/\[id\]\/review-)/, ['review']],
  [/^lib\/domain\/listings\.ts$/, ['review']],
  [/^(app\/admin\/reports\/|app\/\[locale\]\/\(app\)\/report\/|lib\/server\/listing-reports\.ts|lib\/domain\/listing-reports\.ts)/, ['reports', 'review', 'edit-published']],
  [/^(lib\/server\/listing-revisions\.ts|lib\/domain\/listing-revisions\.ts|app\/admin\/review\/changes\/)/, ['edit-published', 'review']],
  [/^app\/\[locale\]\/\(app\)\/host\/listings\/\[id\]\//, ['edit-published']],
  [/^(lib\/server\/calendar\.ts|lib\/domain\/(availability|time-zone)\.ts)/, ['listings', 'review', 'public-listing']],
  [/^(app\/\[locale\]\/\(app\)\/host\/calendar\/|lib\/server\/host-calendar\.ts|lib\/domain\/calendar-view\.ts)/, ['calendar', 'public-listing']],
  [/^(components\/map\/approximate|app\/\[locale\]\/\(dev\)\/)/, ['map', 'public-listing']],
  [/^(app\/\[locale\]\/\(public\)\/hosts\/|lib\/server\/host-profile\.ts|lib\/domain\/account-display\.ts)/, ['public-listing']],
  [/^(app\/\[locale\]\/\(app\)\/host\/profile\/|lib\/server\/host-profile\.ts|components\/site\/account-menu)/, ['host']],
  [/^lib\/server\/profile\.ts$/, ['host']],
  [/^app\/api\/internal\//, ['internal-endpoints']],
  [
    /^(app\/\[locale\]\/\(public\)\/listings\/\[listing\]\/(actions|request-form)|app\/\[locale\]\/\(app\)\/(account|host)\/requests\/|components\/requests\/|lib\/(server|domain)\/booking-requests\.ts)/,
    ['requests'],
  ],
  [
    /^(app\/\[locale\]\/\(public\)\/listings\/\[listing\]\/(actions|contact-host)|app\/\[locale\]\/\(app\)\/(account|host)\/messages\/|app\/\[locale\]\/\(app\)\/chat-actions\.ts|app\/admin\/messages\/|components\/chat\/|components\/requests\/|lib\/(server|domain)\/(chat|booking-requests)\.ts)/,
    ['chat'],
  ],
  [/^(app\/\[locale\]\/\(public\)\/listings\/|lib\/server\/(public-listings|explore)\.ts|lib\/domain\/(public-listing|explore)\.ts|app\/sitemap\.ts|app\/\[locale\]\/\(public\)\/(explore|miami)\/|components\/explore\/|components\/map\/explore-map)/, ['public-listing']],
];

// Anything a screen is made of: run responsive.test.ts (phone, tablet, desktop layouts).
const UI = /^(app\/|components\/|messages\/)/;

function git(cmd) {
  return execSync(`git ${cmd}`, { encoding: 'utf8' }).trim();
}

function changedFiles() {
  const remotes = git('remote').split(/\s+/).filter(Boolean);
  const base = ['origin', ...remotes]
    .map((r) => `${r}/main`)
    .find((ref) => {
      try {
        git(`rev-parse --verify --quiet ${ref}`);
        return true;
      } catch {
        return false;
      }
    });
  const files = new Set();
  if (base) {
    const mergeBase = git(`merge-base HEAD ${base}`);
    for (const f of git(`diff --name-only ${mergeBase}`).split('\n')) if (f) files.add(f);
  }
  for (const line of git('status --porcelain --untracked-files=all').split('\n')) {
    const f = line.slice(3).trim().replace(/^"|"$/g, '');
    if (f) files.add(f.includes(' -> ') ? f.split(' -> ')[1] : f);
  }
  return [...files].map((f) => f.replace(/\\/g, '/'));
}

function select(files) {
  const reasons = new Map(); // spec → why
  const add = (spec, why) => reasons.has(spec) || reasons.set(spec, why);
  const fullBecause = files.find((f) => FULL.some((re) => re.test(f)));
  if (fullBecause) return { full: true, why: fullBecause };

  add('smoke', 'siempre');
  for (const f of files) {
    const spec = f.match(/^tests\/e2e\/([\w-]+)\.test\.ts$/)?.[1];
    if (spec) add(spec, f);
    for (const [re, specs] of RULES) if (re.test(f)) specs.forEach((s) => add(s, f));
    if (UI.test(f)) add('responsive', f);
  }
  return { full: false, reasons };
}

let selection;
if (all) {
  selection = { full: true, why: '--all' };
} else {
  selection = select(filesArg ? filesArg.slice(8).split(',').filter(Boolean) : changedFiles());
}

let files = [];
if (selection.full) {
  console.log(`[e2e] Suite completa (${selection.why}).`);
} else {
  console.log('[e2e] Specs elegidos:');
  for (const [spec, why] of selection.reasons) console.log(`  - ${spec}.test.ts  ← ${why}`);
  files = [...selection.reasons.keys()].map((s) => `tests/e2e/${s}.test.ts`);
}
console.log(`[e2e] Servidor: ${server === 'build' ? 'next build + next start' : server === 'start' ? 'next start (build anterior)' : 'next dev'}`);
if (dryRun) process.exit(0);

const result = spawnSync('npx', ['playwright', 'test', ...files, ...passThrough], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, E2E_SERVER: server },
});
process.exit(result.status ?? 1);
