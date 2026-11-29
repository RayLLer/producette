import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { signedIn } from './helpers';
import { db } from '@/lib/server/db';
import {
  countMyUnread,
  markAllMyNotificationsRead,
  markMyNotificationRead,
  notify,
} from '@/lib/server/notifications';

let owner: Client;
let u1: { id: string; email: string | undefined };
let u2: { id: string; email: string | undefined };
const created: string[] = [];

beforeAll(async () => {
  u1 = { id: (await signedIn('cliente1')).userId, email: undefined };
  u2 = { id: (await signedIn('cliente2')).userId, email: undefined };
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
});

afterAll(async () => {
  if (created.length) {
    await owner.query('delete from public.email_outbox where dedupe_key = any($1)', [created.map((id) => `notification/${id}`)]);
    await owner.query('delete from public.notifications where id = any($1)', [created]);
  }
  await owner.end();
});

async function create(userId: string, email = false) {
  const id = await db.transaction((tx) => notify(tx, { userId, kind: 'test', link: '/es/account', email }));
  created.push(id);
  return id;
}

describe('notifications', () => {
  it('guarda tipo y enlace sin idioma; con email, encola el correo en la misma transacción', async () => {
    const id = await create(u1.id, true);
    const n = await owner.query('select kind, link, read_at from public.notifications where id = $1', [id]);
    expect(n.rows[0]).toMatchObject({ kind: 'test', link: '/account', read_at: null });
    const o = await owner.query('select template, status, to_user_id from public.email_outbox where dedupe_key = $1', [
      `notification/${id}`,
    ]);
    expect(o.rows[0]).toMatchObject({ template: 'notification', status: 'pending', to_user_id: u1.id });
    // Do not let a later sweep send it.
    await owner.query(`update public.email_outbox set status = 'skipped', skip_reason = 'test' where dedupe_key = $1`, [
      `notification/${id}`,
    ]);
  });

  it('si la transacción se deshace, no quedan ni el aviso ni el email', async () => {
    let id = '';
    await db
      .transaction(async (tx) => {
        id = await notify(tx, { userId: u1.id, kind: 'test', email: true });
        throw new Error('rollback');
      })
      .catch(() => {});
    const n = await owner.query('select count(*)::int as n from public.notifications where id = $1', [id]);
    const o = await owner.query('select count(*)::int as n from public.email_outbox where dedupe_key = $1', [
      `notification/${id}`,
    ]);
    expect([n.rows[0].n, o.rows[0].n]).toEqual([0, 0]);
  });

  it('nadie marca como leído el aviso de otra persona', async () => {
    const id = await create(u1.id);
    const result = await markMyNotificationRead(u2, id);
    expect(result.found).toBe(false);
    const n = await owner.query('select read_at from public.notifications where id = $1', [id]);
    expect(n.rows[0].read_at).toBeNull();

    expect(await markMyNotificationRead(u1, id)).toEqual({ found: true, link: '/account' });
  });

  it('marcar todas solo toca los avisos propios', async () => {
    const mine = await create(u1.id);
    const other = await create(u2.id);
    await markAllMyNotificationsRead(u1);
    const rows = await owner.query('select id, read_at is not null as read from public.notifications where id = any($1)', [
      [mine, other],
    ]);
    const byId = Object.fromEntries(rows.rows.map((r) => [r.id, r.read]));
    expect(byId[mine]).toBe(true);
    expect(byId[other]).toBe(false);
    expect(await countMyUnread(u1)).toBe(0);
  });
});
