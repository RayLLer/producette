import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { signedIn } from './helpers';
import { handleStripeEvent } from '@/lib/server/stripe/dispatch';

// Simulated Stripe Identity events through the real dispatcher, against dev. No call to Stripe.
const RUN = randomUUID().slice(0, 8);
let owner: Client;
let userId: string;
let otherId: string;
const sessionId = `vs_test_${RUN}`;
const eventIds: string[] = [];

beforeAll(async () => {
  ({ userId } = await signedIn('cliente1'));
  ({ userId: otherId } = await signedIn('cliente2'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
  await owner.query('insert into public.identity_verifications (user_id, stripe_session_id) values ($1, $2)', [
    userId,
    sessionId,
  ]);
});

afterAll(async () => {
  const notes = await owner.query(
    `select id from public.notifications where user_id = $1 and kind like 'identity-%' and created_at > now() - interval '1 hour'`,
    [userId],
  );
  const ids = notes.rows.map((r) => r.id);
  await owner.query('delete from public.email_outbox where dedupe_key = any($1)', [ids.map((id) => `notification/${id}`)]);
  await owner.query('delete from public.notifications where id = any($1)', [ids]);
  await owner.query('delete from public.identity_verifications where stripe_session_id like $1', [`vs_test_${RUN}%`]);
  await owner.query('update public.accounts set identity_verified_at = null where id = $1', [userId]);
  await owner.query('delete from public.stripe_events where id = any($1)', [eventIds]);
  await owner.end();
});

function identityEvent(type: string, session: Record<string, unknown>) {
  const id = `evt_test_${RUN}_${eventIds.length}`;
  eventIds.push(id);
  return {
    id,
    type,
    source: 'platform' as const,
    stripeAccountId: null,
    payload: { id, type, data: { object: session } },
  };
}

async function attempt() {
  const { rows } = await owner.query(
    'select status, last_error_code, verified_at is not null as verified from public.identity_verifications where stripe_session_id = $1',
    [sessionId],
  );
  return rows[0];
}

describe('eventos de Stripe Identity', () => {
  it('requires_input guarda el motivo y avisa en la web y por email', async () => {
    const result = await handleStripeEvent(
      identityEvent('identity.verification_session.requires_input', {
        id: sessionId,
        metadata: { user_id: userId },
        last_error: { code: 'selfie_face_mismatch' },
      }),
    );
    expect(result).toBe('processed');
    expect(await attempt()).toMatchObject({ status: 'requires_input', last_error_code: 'selfie_face_mismatch' });

    const note = await owner.query(
      `select id from public.notifications where user_id = $1 and kind = 'identity-needs-input' order by created_at desc limit 1`,
      [userId],
    );
    const outbox = await owner.query('select status from public.email_outbox where dedupe_key = $1', [
      `notification/${note.rows[0].id}`,
    ]);
    expect(outbox.rows[0]?.status).toBe('pending');
    await owner.query(`update public.email_outbox set status = 'skipped', skip_reason = 'test' where dedupe_key = $1`, [
      `notification/${note.rows[0].id}`,
    ]);
  });

  it('verified marca la cuenta como verificada y avisa en la web y por email', async () => {
    await handleStripeEvent(
      identityEvent('identity.verification_session.verified', { id: sessionId, metadata: { user_id: userId } }),
    );
    expect(await attempt()).toMatchObject({ status: 'verified', last_error_code: null, verified: true });
    const account = await owner.query('select identity_verified_at from public.accounts where id = $1', [userId]);
    expect(account.rows[0].identity_verified_at).not.toBeNull();

    const note = await owner.query(
      `select id from public.notifications where user_id = $1 and kind = 'identity-verified' order by created_at desc limit 1`,
      [userId],
    );
    const outbox = await owner.query('select status from public.email_outbox where dedupe_key = $1', [
      `notification/${note.rows[0].id}`,
    ]);
    expect(outbox.rows[0]?.status).toBe('pending');
    await owner.query(`update public.email_outbox set status = 'skipped', skip_reason = 'test' where dedupe_key = $1`, [
      `notification/${note.rows[0].id}`,
    ]);
  });

  it('un evento que llega tarde no baja de verificada', async () => {
    await handleStripeEvent(
      identityEvent('identity.verification_session.processing', { id: sessionId, metadata: { user_id: userId } }),
    );
    expect(await attempt()).toMatchObject({ status: 'verified' });
  });

  it('una sesión con el usuario de otra persona en los metadatos se ignora', async () => {
    const other = `vs_test_${RUN}_other`;
    await owner.query('insert into public.identity_verifications (user_id, stripe_session_id) values ($1, $2)', [
      otherId,
      other,
    ]);
    await handleStripeEvent(
      identityEvent('identity.verification_session.verified', { id: other, metadata: { user_id: userId } }),
    );
    const { rows } = await owner.query('select status from public.identity_verifications where stripe_session_id = $1', [
      other,
    ]);
    expect(rows[0].status).toBe('created');
    const account = await owner.query('select identity_verified_at from public.accounts where id = $1', [otherId]);
    expect(account.rows[0].identity_verified_at).toBeNull();
  });

  it('una sesión que Producette no creó (por ejemplo, de stripe trigger) no hace nada', async () => {
    const result = await handleStripeEvent(
      identityEvent('identity.verification_session.verified', { id: `vs_unknown_${RUN}`, metadata: {} }),
    );
    expect(result).toBe('processed');
  });
});

describe('avisos de "hay que repetir"', () => {
  it('varios fallos seguidos no acumulan avisos mientras uno sigue sin leer', async () => {
    const session = `vs_test_${RUN}_retries`;
    await owner.query('insert into public.identity_verifications (user_id, stripe_session_id) values ($1, $2)', [
      otherId,
      session,
    ]);
    // Known starting point: no unread "needs input" notice for this user.
    await owner.query(
      `update public.notifications set read_at = now()
       where user_id = $1 and kind = 'identity-needs-input' and read_at is null`,
      [otherId],
    );
    for (const type of ['requires_input', 'processing', 'requires_input'] as const) {
      await handleStripeEvent(
        identityEvent(`identity.verification_session.${type}`, {
          id: session,
          metadata: { user_id: otherId },
          last_error: { code: 'document_unverified_other' },
        }),
      );
    }
    const after = await owner.query(
      `select id from public.notifications where user_id = $1 and kind = 'identity-needs-input' and read_at is null`,
      [otherId],
    );
    expect(after.rows.length).toBe(1);
    // Clean up what this test created for cliente2.
    const ids = after.rows.map((r) => r.id);
    await owner.query('delete from public.email_outbox where dedupe_key = any($1)', [ids.map((id) => `notification/${id}`)]);
    await owner.query('delete from public.notifications where id = any($1)', [ids]);
  });
});
