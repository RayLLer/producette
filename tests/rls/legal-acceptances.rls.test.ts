import { beforeAll, describe, expect, it } from 'vitest';
import { signedIn, withRollback } from './helpers';

// Every test runs inside a transaction that is rolled back: legal_acceptances is insert-only
// evidence, so committed test rows could never be removed from dev.
let userId: string;

beforeAll(async () => {
  ({ userId } = await signedIn('cliente1'));
});

describe('legal_acceptances', () => {
  it('guarda documento, versión, fecha e IP', async () => {
    await withRollback(async (pg) => {
      const { rows } = await pg.query(
        `insert into public.legal_acceptances (user_id, document, version, ip, user_agent)
         values ($1, 'terms', 'test-v', '203.0.113.7', 'vitest') returning accepted_at, host(ip) as ip`,
        [userId],
      );
      expect(rows[0].ip).toBe('203.0.113.7');
      expect(rows[0].accepted_at).toBeInstanceOf(Date);
    });
  });

  it('no admite cambios ni borrados, ni siquiera del dueño de la base', async () => {
    await withRollback(async (pg) => {
      await pg.query(
        `insert into public.legal_acceptances (user_id, document, version) values ($1, 'privacy', 'test-v')`,
        [userId],
      );
      await pg.query('savepoint s');
      await expect(
        pg.query(`update public.legal_acceptances set version = 'x' where user_id = $1 and version = 'test-v'`, [userId]),
      ).rejects.toThrow(/solo de inserción/);
      await pg.query('rollback to savepoint s');
      await expect(
        pg.query(`delete from public.legal_acceptances where user_id = $1 and version = 'test-v'`, [userId]),
      ).rejects.toThrow(/solo de inserción/);
    });
  });

  it('la misma versión de un documento se guarda una sola vez por usuario', async () => {
    await withRollback(async (pg) => {
      const insert = `insert into public.legal_acceptances (user_id, document, version) values ($1, 'adult', 'test-v')`;
      await pg.query(insert, [userId]);
      await expect(pg.query(insert, [userId])).rejects.toThrow(/duplicate key/);
    });
  });

  it('solo acepta los documentos conocidos', async () => {
    await withRollback(async (pg) => {
      await expect(
        pg.query(`insert into public.legal_acceptances (user_id, document, version) values ($1, 'cookies', '1')`, [userId]),
      ).rejects.toThrow(/check constraint/);
    });
  });
});
