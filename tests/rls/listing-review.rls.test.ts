import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { sql } from 'drizzle-orm';
import { signedIn } from './helpers';
import { db, type Tx } from '@/lib/server/db';
import { createListingDraft, saveListingDraft } from '@/lib/server/listings';
import { approveListing, rejectListing, setListingPaused, submitListing } from '@/lib/server/listing-review';
import { ListingDraftInput } from '@/lib/domain/listings';
import type { PanelViewer } from '@/lib/server/auth';

// Review of listings against dev (N3, part 4a): submit, approve with the founder number, reject,
// pause and resume. Approvals and rejections run inside a transaction that is rolled back
// (audit_log is insert-only and founder numbers are permanent); everything else is removed in
// afterAll, and host1's identity and payout account are restored.
class Rollback extends Error {}
async function rolledBack<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  let result: T | undefined;
  await db
    .transaction(async (tx) => {
      result = await fn(tx);
      throw new Rollback();
    })
    .catch((err) => {
      if (!(err instanceof Rollback)) throw err;
    });
  return result as T;
}

let owner: Client;
let hostId: string;
let otherHostId: string;
let reviewer: PanelViewer;
let previousVerifiedAt: string | null = null;
let insertedPayouts = false;
const created: string[] = [];
const host = () => ({ id: hostId, email: undefined });

async function completeLocation(): Promise<string> {
  const draft = await createListingDraft(host(), { kind: 'location', typeKey: 'loft-o-estudio', primaryLocale: 'es', title: 'Revisión de prueba (RLS)' });
  if (!draft.ok) throw new Error(draft.error);
  created.push(draft.id);
  await saveListingDraft(
    host(),
    draft.id,
    ListingDraftInput.parse({ primaryLocale: 'es', titleEs: 'Revisión de prueba (RLS)', descriptionEs: 'Loft para pruebas.', hourlyPrice: '150', minHours: '3', capacity: '20' }),
    {
      zoneKey: 'wynwood',
      serviceZones: [],
      coversAllMiami: false,
      featureKeys: [],
      location: { address: '250 NW 23rd St, Miami', lat: 25.8005, lng: -80.1994 },
      weeklyHours: [{ weekday: 1, startMinute: 9 * 60, durationMinutes: 8 * 60 }],
    },
  );
  for (let i = 0; i < 5; i++) {
    await owner.query('insert into public.listing_photos (id, listing_id, position, width, height) values (gen_random_uuid(), $1, $2, 1600, 1200)', [draft.id, i]);
  }
  return draft.id;
}

async function status(id: string, tx?: Tx) {
  if (tx) {
    const { rows } = await tx.execute<{ status: string }>(sql`select status from public.listings where id = ${id}`);
    return rows[0]?.status;
  }
  return (await owner.query('select status from public.listings where id = $1', [id])).rows[0]?.status;
}

beforeAll(async () => {
  ({ userId: hostId } = await signedIn('host1'));
  ({ userId: otherHostId } = await signedIn('fundador1'));
  const { userId: soporteId } = await signedIn('soporte1');
  reviewer = { id: soporteId, email: undefined, role: 'soporte' };
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
  previousVerifiedAt = (await owner.query('select identity_verified_at from public.accounts where id = $1', [hostId])).rows[0].identity_verified_at;
});

afterAll(async () => {
  if (created.length) {
    for (const table of ['listing_photos', 'listing_locations', 'listing_service_zones', 'listing_feature_links', 'listing_weekly_hours']) {
      await owner.query(`delete from public.${table} where listing_id = any($1)`, [created]);
    }
    await owner.query('delete from public.listings where id = any($1)', [created]);
  }
  await owner.query('update public.accounts set identity_verified_at = $1 where id = $2', [previousVerifiedAt, hostId]);
  if (insertedPayouts) await owner.query(`delete from public.host_stripe_accounts where user_id = $1 and stripe_account_id like 'acct_test_review_%'`, [hostId]);
  await owner.end();
});

describe('enviar a revisión', () => {
  it('sin identidad ni cuenta de cobro no se envía, y dice qué falta', async () => {
    await owner.query('update public.accounts set identity_verified_at = null where id = $1', [hostId]);
    const payouts = await owner.query('select 1 from public.host_stripe_accounts where user_id = $1', [hostId]);
    const id = await completeLocation();
    const result = await submitListing(host(), id, { ownershipDeclared: true });
    expect(result).toMatchObject({ ok: false, error: 'incomplete' });
    if (!result.ok) {
      expect(result.missing).toContain('identity');
      if (payouts.rowCount === 0) expect(result.missing).toContain('payouts');
    }
  });

  it('con todo listo: la locación exige la declaración, pasa a revisión y no se envía dos veces', async () => {
    await owner.query('update public.accounts set identity_verified_at = now() where id = $1', [hostId]);
    const has = await owner.query('select 1 from public.host_stripe_accounts where user_id = $1', [hostId]);
    if (has.rowCount === 0) {
      await owner.query('insert into public.host_stripe_accounts (user_id, stripe_account_id) values ($1, $2)', [hostId, `acct_test_review_${Date.now()}`]);
      insertedPayouts = true;
    }
    const id = await completeLocation();
    expect(await submitListing(host(), id, { ownershipDeclared: false })).toEqual({ ok: false, error: 'ownershipRequired' });
    expect(await submitListing({ id: otherHostId, email: undefined }, id, { ownershipDeclared: true })).toEqual({ ok: false, error: 'notFound' });
    expect(await submitListing(host(), id, { ownershipDeclared: true })).toEqual({ ok: true });
    const { rows } = await owner.query('select status, submitted_at, ownership_declared_at from public.listings where id = $1', [id]);
    expect(rows[0].status).toBe('in_review');
    expect(rows[0].submitted_at).not.toBeNull();
    expect(rows[0].ownership_declared_at).not.toBeNull();
    expect(await submitListing(host(), id, { ownershipDeclared: true })).toEqual({ ok: false, error: 'wrongStatus' });
  });
});

describe('decisión del panel (se deshace al terminar)', () => {
  let inReview: string;

  beforeAll(async () => {
    inReview = await completeLocation();
    await owner.query(`update public.listings set status = 'in_review', submitted_at = now() where id = $1`, [inReview]);
  });

  it('aprobar publica, da número de fundador si quedan lugares, deja bitácora y avisa', async () => {
    const out = await rolledBack(async (tx) => {
      await tx.execute(sql`update public.profiles set founder_number = null where user_id = ${hostId} and segment = 'host'`);
      const { rows: f } = await tx.execute<{ n: number; highest: number | null }>(
        sql`select count(*)::int as n, max(founder_number) as highest from public.profiles where founder_number is not null`,
      );
      const result = await approveListing(reviewer, inReview, 'Todo en orden', tx);
      const { rows: audit } = await tx.execute<{ action: string; actor_role: string }>(
        sql`select action, actor_role from public.audit_log where entity_id = ${inReview} order by id desc limit 1`,
      );
      const { rows: notes } = await tx.execute<{ kind: string }>(
        sql`select kind from public.notifications where user_id = ${hostId} and kind in ('listing-approved', 'host-founder') and created_at > now() - interval '1 minute'`,
      );
      const { rows: listing } = await tx.execute<{ published: boolean }>(sql`select published_at is not null as published from public.listings where id = ${inReview}`);
      const { rows: rank } = await tx.execute<{ new_bonus: number }>(sql`select (components->>'newBonus')::int as new_bonus from public.listing_rankings where listing_id = ${inReview}`);
      return { result, before: f[0]!, status: await status(inReview, tx), audit: audit[0], notes: notes.map((n) => n.kind).sort(), listing: listing[0], rank: rank[0] };
    });
    expect(out.status).toBe('published');
    expect(out.listing?.published).toBe(true);
    expect(out.rank).toEqual({ new_bonus: 10 }); // ranked on approval, with the new-listing bonus
    expect(out.audit).toEqual({ action: 'listing.approve', actor_role: 'soporte' });
    if (out.before.n < 100) {
      expect(out.result).toEqual({ ok: true, founderNumber: (out.before.highest ?? 0) + 1 });
      expect(out.notes).toEqual(['host-founder', 'listing-approved']);
    } else {
      expect(out.result).toEqual({ ok: true, founderNumber: null });
    }
    expect(await status(inReview)).toBe('in_review'); // rolled back
  });

  it('quien ya es fundador conserva su número', async () => {
    const out = await rolledBack(async (tx) => {
      await tx.execute(sql`update public.profiles set founder_number = 9999 where user_id = ${hostId} and segment = 'host'`);
      return approveListing(reviewer, inReview, 'Todo en orden', tx);
    });
    expect(out).toEqual({ ok: true, founderNumber: null });
  });

  it('rechazar guarda el motivo para el Host y le avisa', async () => {
    const out = await rolledBack(async (tx) => {
      const result = await rejectListing(reviewer, inReview, 'Faltan fotos del baño', tx);
      const { rows } = await tx.execute<{ status: string; rejection_reason: string }>(sql`select status, rejection_reason from public.listings where id = ${inReview}`);
      const { rows: notes } = await tx.execute<{ params: { reason: string } }>(
        sql`select params from public.notifications where user_id = ${hostId} and kind = 'listing-rejected' order by created_at desc limit 1`,
      );
      return { result, row: rows[0], note: notes[0] };
    });
    expect(out.result).toEqual({ ok: true });
    expect(out.row).toEqual({ status: 'rejected', rejection_reason: 'Faltan fotos del baño' });
    expect(out.note?.params.reason).toBe('Faltan fotos del baño');
  });

  it('solo se decide lo que está en revisión', async () => {
    const draft = await completeLocation();
    const out = await rolledBack((tx) => approveListing(reviewer, draft, 'x', tx));
    expect(out).toEqual({ ok: false, error: 'wrongStatus' });
  });
});

describe('pausar y reanudar (Host, sin revisión)', () => {
  it('publicada ↔ pausada, solo su Host y solo desde esos estados', async () => {
    const id = await completeLocation();
    expect(await setListingPaused(host(), id, 'pause')).toEqual({ ok: false, error: 'wrongStatus' });
    await owner.query(`update public.listings set status = 'published' where id = $1`, [id]);
    expect(await setListingPaused({ id: otherHostId, email: undefined }, id, 'pause')).toEqual({ ok: false, error: 'notFound' });
    expect(await setListingPaused(host(), id, 'pause')).toEqual({ ok: true });
    expect(await status(id)).toBe('paused');
    expect(await setListingPaused(host(), id, 'resume')).toEqual({ ok: true });
    expect(await status(id)).toBe('published');
  });
});
