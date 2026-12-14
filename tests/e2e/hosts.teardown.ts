import fs from 'node:fs';
import { test as teardown } from '@playwright/test';
import { Client } from 'pg';
import { verifiedHostsFile } from './support';

// Puts back the identity of the Hosts that hosts.setup.ts verified for the run.
teardown('Hosts vuelven a su identidad del seed', async () => {
  if (!fs.existsSync(verifiedHostsFile) || !process.env.DATABASE_URL) return;
  const saved = JSON.parse(fs.readFileSync(verifiedHostsFile, 'utf8')) as Record<string, string | null>;
  const c = new Client({ connectionString: process.env.DATABASE_URL });
  await c.connect();
  try {
    for (const [email, verifiedAt] of Object.entries(saved)) {
      await c.query(
        'update public.accounts set identity_verified_at = $1 where id = (select id from auth.users where email = $2)',
        [verifiedAt, email],
      );
    }
  } finally {
    await c.end();
  }
  fs.rmSync(verifiedHostsFile);
});
