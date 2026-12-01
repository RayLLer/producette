import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { signedIn } from './helpers';
import { db } from '@/lib/server/db';
import { activateHostMode, applyHostAccountStatus } from '@/lib/server/host';

// Modo Host against dev, without calling Stripe: activation and the payout status that the v2
// webhook (or the return from Stripe) applies to host_stripe_accounts.
const RUN = randomUUID().slice(0, 8);
const accountId = `acct_test_host_${RUN}`;
let owner: Client;
let clientId: string;
let clientEmail: string;
let hostId: string;
let clientHadHost = false;

beforeAll(async () => {
  ({ userId: clientId } = await signedIn('cliente1'));
  ({ userId: hostId } = await signedIn('host1'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
  const { rows } = await owner.query('select email from auth.users where id = $1', [clientId]);
  clientEmail = rows[0].email;
  const existing = await owner.query(`select 1 from public.profiles where user_id = $1 and segment = 'host'`, [
    clientId,
  ]);
  clientHadHost = existing.rowCount === 1;
  await owner.query('insert into public.host_stripe_accounts (user_id, stripe_account_id) values ($1, $2)', [
    hostId,
    accountId,
  ]);
});

afterAll(async () => {
  const notes = await owner.query(
    `select id from public.notifications where user_id = $1 and kind like 'host-payouts-%' and created_at > now() - interval '1 hour'`,
    [hostId],
  );
  const ids = notes.rows.map((r) => r.id);
  await owner.query('delete from public.email_outbox where dedupe_key = any($1)', [ids.map((id) => `notification/${id}`)]);
  await owner.query('delete from public.notifications where id = any($1)', [ids]);
  await owner.query('delete from public.host_stripe_accounts where stripe_account_id = $1', [accountId]);
  // cliente1 is a Client in the other tests: undo the activation.
  if (!clientHadHost) {
    await owner.query(`delete from public.profiles where user_id = $1 and segment = 'host'`, [clientId]);
  }
  await owner.query(`update public.accounts set active_mode = 'client' where id = $1`, [clientId]);
  await owner.end();
});

function account(transfers: string, deadline?: string) {
  return {
    configuration: { recipient: { capabilities: { stripe_balance: { stripe_transfers: { status: transfers } } } } },
    requirements: { summary: { minimum_deadline: deadline ? { status: deadline } : null } },
  };
}

async function payoutNotes(kind: string): Promise<number> {
  const { rows } = await owner.query(
    `select count(*)::int as n from public.notifications where user_id = $1 and kind = $2 and created_at > now() - interval '1 hour'`,
    [hostId, kind],
  );
  return rows[0].n;
}

describe('activar Modo Host', () => {
  it('crea el perfil Host con el nombre del Cliente y cambia al Modo Host; repetirlo no duplica', async () => {
    const viewer = { id: clientId, email: clientEmail };
    await activateHostMode(viewer);
    await activateHostMode(viewer);
    const { rows } = await owner.query(
      `select p.segment, p.display_name, p.referral_code, a.active_mode
       from public.profiles p join public.accounts a on a.id = p.user_id
       where p.user_id = $1 order by p.segment`,
      [clientId],
    );
    expect(rows.map((r) => r.segment)).toEqual(['client', 'host']);
    expect(rows[1].display_name).toBe(rows[0].display_name);
    expect(rows[0].active_mode).toBe('host');
    expect(rows[0].referral_code).toBeNull();
    expect(rows[1].referral_code).toMatch(/^[a-z0-9]{10}$/); // the Host's own link
  });
});

describe('estado de cobros del Host', () => {
  it('pendiente no avisa; lista avisa una vez, en la web y por email', async () => {
    await db.transaction((tx) => applyHostAccountStatus(tx, accountId, account('pending', 'currently_due')));
    expect(await payoutNotes('host-payouts-action-needed')).toBe(1);

    await db.transaction((tx) => applyHostAccountStatus(tx, accountId, account('active')));
    await db.transaction((tx) => applyHostAccountStatus(tx, accountId, account('active')));
    expect(await payoutNotes('host-payouts-ready')).toBe(1);

    const { rows } = await owner.query(
      'select transfers_status, requirements_status, stripe_synced_at is not null as synced from public.host_stripe_accounts where stripe_account_id = $1',
      [accountId],
    );
    expect(rows[0]).toEqual({ transfers_status: 'active', requirements_status: null, synced: true });

    const note = await owner.query(
      `select id from public.notifications where user_id = $1 and kind = 'host-payouts-ready' order by created_at desc limit 1`,
      [hostId],
    );
    const outbox = await owner.query('select status from public.email_outbox where dedupe_key = $1', [
      `notification/${note.rows[0].id}`,
    ]);
    expect(outbox.rows[0]?.status).toBe('pending');
  });

  it('una cuenta que ningún Host tiene no se toca', async () => {
    await expect(
      db.transaction((tx) => applyHostAccountStatus(tx, `acct_test_nobody_${RUN}`, account('active'))),
    ).resolves.toBeUndefined();
  });
});
