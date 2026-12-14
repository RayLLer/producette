import fs from 'node:fs';
import path from 'node:path';
import { test as setup } from '@playwright/test';
import { Client } from 'pg';
import { VERIFIED_HOSTS, hasSeed, seedEmail, verifiedHostsFile } from './support';

// The public pages only show listings of Hosts with verified identity, and several specs need
// host1 and fundador1 that way. If each spec verified them and restored the old value at the end,
// one spec would undo it while another, on the other worker, still needs it. So it's done once
// for the whole run: here, saving the seed's values, and hosts.teardown.ts puts them back.
setup('Hosts con identidad verificada durante la corrida', async () => {
  setup.skip(!hasSeed || !process.env.DATABASE_URL, 'sin usuarios del seed');
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    const { rows } = await c.query(
      `select u.email, a.identity_verified_at from auth.users u join public.accounts a on a.id = u.id where u.email = any($1)`,
      [VERIFIED_HOSTS.map(seedEmail)],
    );
    // A run that stopped before its teardown left the seed's values here: keep those.
    if (!fs.existsSync(verifiedHostsFile)) {
      fs.mkdirSync(path.dirname(verifiedHostsFile), { recursive: true });
      const saved = Object.fromEntries(rows.map((r) => [r.email, r.identity_verified_at]));
      fs.writeFileSync(verifiedHostsFile, JSON.stringify(saved));
    }
    await c.query(
      `update public.accounts set identity_verified_at = coalesce(identity_verified_at, now())
       where id in (select id from auth.users where email = any($1))`,
      [VERIFIED_HOSTS.map(seedEmail)],
    );
  } finally {
    await c.end();
  }
});
