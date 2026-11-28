import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { signedIn } from './helpers';
import { db } from '@/lib/server/db';
import { enqueueEmail, sendEmailOutbox } from '@/lib/server/emails/outbox';
import { EmailError, type sendEmail } from '@/lib/server/email';

// Runs against producette-dev with a FAKE sender: no real email leaves.
type Send = typeof sendEmail;
type Call = Parameters<Send>[0];

let owner: Client;
let userId: string;
const RUN = randomUUID().slice(0, 8);
const ids: string[] = [];

beforeAll(async () => {
  ({ userId } = await signedIn('cliente1'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
});

afterAll(async () => {
  await owner.query('delete from public.email_outbox where dedupe_key like $1', [`test-${RUN}/%`]);
  await owner.end();
});

async function enqueue(tag: string) {
  const dedupeKey = `test-${RUN}/${tag}`;
  await db.transaction((tx) => enqueueEmail(tx, { template: 'test', toUserId: userId, dedupeKey }));
  const { rows } = await owner.query('select id from public.email_outbox where dedupe_key = $1', [dedupeKey]);
  ids.push(rows[0].id);
  return rows[0].id as string;
}

async function row(id: string) {
  const { rows } = await owner.query(
    `select status, attempts, last_error, skip_reason, resend_id, sent_at is not null as sent,
            lease_until, next_attempt_at > now() as delayed
     from public.email_outbox where id = $1`,
    [id],
  );
  return rows[0];
}

function fakeSender(behaviour: (call: Call) => Awaited<ReturnType<Send>>) {
  const calls: Call[] = [];
  const send: Send = async (call) => {
    calls.push(call);
    return behaviour(call);
  };
  return { send, calls };
}

describe('email_outbox', () => {
  it('encolar dos veces el mismo evento deja una sola fila', async () => {
    const id = await enqueue('dedupe');
    await db.transaction((tx) =>
      enqueueEmail(tx, { template: 'test', toUserId: userId, dedupeKey: `test-${RUN}/dedupe` }),
    );
    const { rows } = await owner.query('select count(*)::int as n from public.email_outbox where dedupe_key = $1', [
      `test-${RUN}/dedupe`,
    ]);
    expect(rows[0].n).toBe(1);
    // Close it so it does not interfere with the following tests.
    await owner.query(`update public.email_outbox set status = 'skipped', skip_reason = 'test' where id = $1`, [id]);
  });

  it('si la transacción se deshace, no queda ningún email', async () => {
    await db
      .transaction(async (tx) => {
        await enqueueEmail(tx, { template: 'test', toUserId: userId, dedupeKey: `test-${RUN}/rollback` });
        throw new Error('rollback');
      })
      .catch(() => {});
    const { rows } = await owner.query('select count(*)::int as n from public.email_outbox where dedupe_key = $1', [
      `test-${RUN}/rollback`,
    ]);
    expect(rows[0].n).toBe(0);
  });

  it('envía con la clave outbox/<id> y marca la fila como enviada', async () => {
    const id = await enqueue('sent');
    const { send, calls } = fakeSender(() => ({ status: 'sent', id: 'resend_fake_1' }));
    const handled = await sendEmailOutbox({ send });

    expect(handled).toContain(id);
    const call = calls.find((c) => c.idempotencyKey === `outbox/${id}`);
    expect(call?.subject).toMatch(/Producette/);
    expect(await row(id)).toMatchObject({ status: 'sent', attempts: 1, resend_id: 'resend_fake_1', sent: true, lease_until: null });

    // Already sent: a new run does not send it again.
    const again = fakeSender(() => ({ status: 'sent', id: 'x' }));
    await sendEmailOutbox({ send: again.send });
    expect(again.calls.some((c) => c.idempotencyKey === `outbox/${id}`)).toBe(false);
  });

  it('un error reintentable deja la fila pendiente con espera; uno no reintentable la marca fallida', async () => {
    const retry = await enqueue('retry');
    const { send } = fakeSender((call) => {
      if (call.idempotencyKey === `outbox/${retry}`) throw new EmailError('rate_limit_exceeded', 429, true);
      return { status: 'sent', id: 'x' };
    });
    await sendEmailOutbox({ send });
    expect(await row(retry)).toMatchObject({
      status: 'pending',
      attempts: 1,
      last_error: 'rate_limit_exceeded',
      delayed: true,
      lease_until: null,
    });

    // Not due yet: the next run skips it.
    const next = fakeSender(() => ({ status: 'sent', id: 'x' }));
    await sendEmailOutbox({ send: next.send });
    expect(next.calls.some((c) => c.idempotencyKey === `outbox/${retry}`)).toBe(false);

    const fail = await enqueue('fail');
    const failing = fakeSender(() => {
      throw new EmailError('validation_error', 422, false);
    });
    await sendEmailOutbox({ send: failing.send });
    expect(await row(fail)).toMatchObject({ status: 'failed', last_error: 'validation_error' });
    await owner.query(`update public.email_outbox set status = 'skipped', skip_reason = 'test' where id = $1`, [retry]);
  });

  it('un destinatario fuera de la lista permitida queda como omitido', async () => {
    const id = await enqueue('blocked');
    const { send } = fakeSender(() => ({ status: 'blocked' }));
    await sendEmailOutbox({ send });
    expect(await row(id)).toMatchObject({ status: 'skipped', skip_reason: 'not_in_allowlist' });
  });

  it('dos sweeps a la vez envían cada email exactamente una vez', async () => {
    const mine = await Promise.all(['c1', 'c2', 'c3', 'c4', 'c5'].map(enqueue));
    const a = fakeSender(() => ({ status: 'sent', id: 'a' }));
    const b = fakeSender(() => ({ status: 'sent', id: 'b' }));
    await Promise.all([sendEmailOutbox({ send: a.send }), sendEmailOutbox({ send: b.send })]);

    const keys = [...a.calls, ...b.calls].map((c) => c.idempotencyKey).filter((k) => mine.some((id) => k === `outbox/${id}`));
    expect(keys.sort()).toEqual(mine.map((id) => `outbox/${id}`).sort());
  });
});
