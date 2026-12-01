import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { sql } from 'drizzle-orm';
import type { SupabaseClient } from '@supabase/supabase-js';
import { signedIn } from './helpers';
import { db, type Tx } from '@/lib/server/db';
import { applyReferral, findHostByReferralCode } from '@/lib/server/referral';
import type { ReferralClick } from '@/lib/domain/referral';

// Host's own link against dev. Every case runs in a transaction that is rolled back: the new
// accounts it creates (auth.users + trigger) and their changes never stay in the base.
const DAY = 24 * 60 * 60 * 1000;
let owner: Client;
let host1Id: string;
let host1Code: string;
let cliente1Id: string;
let c1: SupabaseClient;

class Rollback extends Error {}

/** Runs fn with a brand-new account (created now, no onboarding) and rolls everything back. */
async function withNewAccount<T>(fn: (tx: Tx, userId: string) => Promise<T>): Promise<T> {
  let result: T | undefined;
  await db
    .transaction(async (tx) => {
      const id = randomUUID();
      await tx.execute(
        sql`insert into auth.users (id, email, aud, role) values (${id}, ${`referral-${id}@example.com`}, 'authenticated', 'authenticated')`,
      );
      result = await fn(tx, id);
      throw new Rollback();
    })
    .catch((err) => {
      if (!(err instanceof Rollback)) throw err;
    });
  return result as T;
}

async function referredBy(tx: Tx, userId: string): Promise<string | null> {
  const rows = await tx.execute<{ referred_by_host_id: string | null }>(
    sql`select referred_by_host_id from public.accounts where id = ${userId}`,
  );
  return rows.rows[0]?.referred_by_host_id ?? null;
}

beforeAll(async () => {
  ({ userId: host1Id } = await signedIn('host1'));
  ({ client: c1, userId: cliente1Id } = await signedIn('cliente1'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
  const { rows } = await owner.query(`select referral_code from public.profiles where user_id = $1 and segment = 'host'`, [
    host1Id,
  ]);
  host1Code = rows[0].referral_code;
});

afterAll(async () => {
  await owner.end();
});

describe('código del enlace propio', () => {
  it('cada perfil Host tiene un código y los perfiles Cliente no', async () => {
    const { rows } = await owner.query(
      `select count(*) filter (where segment = 'host' and referral_code is null)::int as hosts_without,
              count(*) filter (where segment = 'client' and referral_code is not null)::int as clients_with
       from public.profiles`,
    );
    expect(rows[0]).toEqual({ hosts_without: 0, clients_with: 0 });
    expect(host1Code).toMatch(/^[a-z0-9]{8,16}$/);
  });

  it('el código lleva al Host; uno inventado, a nadie', async () => {
    expect((await findHostByReferralCode(host1Code))?.userId).toBe(host1Id);
    expect(await findHostByReferralCode('zzzzzzzzzz')).toBeNull();
    expect(await findHostByReferralCode("x' or 1=1")).toBeNull();
  });

  it('el navegador no puede cambiar su código ni su Host de referencia', async () => {
    const profile = await c1.from('profiles').update({ referral_code: 'abcdefgh23' }).eq('user_id', cliente1Id);
    expect(profile.error?.code).toBe('42501');
    const account = await c1.from('accounts').update({ referred_by_host_id: host1Id }).eq('id', cliente1Id);
    expect(account.error?.code).toBe('42501');
  });
});

describe('registro desde el enlace', () => {
  const clickDaysAgo = (days: number): ReferralClick => ({ code: host1Code, clickedAt: new Date(Date.now() - days * DAY) });

  it('una cuenta nueva que abrió el enlace antes queda con ese Host', async () => {
    const result = await withNewAccount(async (tx, id) => {
      await applyReferral(tx, id, [clickDaysAgo(3)]);
      return referredBy(tx, id);
    });
    expect(result).toBe(host1Id);
  });

  it('un clic de hace más de 30 días o un código inventado no cuentan', async () => {
    const result = await withNewAccount(async (tx, id) => {
      await applyReferral(tx, id, [clickDaysAgo(31), { code: 'zzzzzzzzzz', clickedAt: new Date(Date.now() - DAY) }]);
      return referredBy(tx, id);
    });
    expect(result).toBeNull();
  });

  it('un clic posterior a crear la cuenta no cuenta', async () => {
    const result = await withNewAccount(async (tx, id) => {
      await applyReferral(tx, id, [{ code: host1Code, clickedAt: new Date(Date.now() + 60_000) }]);
      return referredBy(tx, id);
    });
    expect(result).toBeNull();
  });

  it('una cuenta que ya hizo su onboarding no cambia (la persona ya existía)', async () => {
    const result = await withNewAccount(async (tx) => {
      // cliente1 accepted the legal documents long ago; pretend its click came first.
      const [row] = (
        await tx.execute<{ ms: number }>(
          sql`select (extract(epoch from created_at) * 1000)::float8 as ms from public.accounts where id = ${cliente1Id}`,
        )
      ).rows;
      const before = new Date(row!.ms - DAY);
      expect(Number.isNaN(before.getTime())).toBe(false);
      await applyReferral(tx, cliente1Id, [{ code: host1Code, clickedAt: before }]);
      return referredBy(tx, cliente1Id);
    });
    expect(result).toBeNull();
  });
});
