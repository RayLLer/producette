import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { sql } from 'drizzle-orm';
import type { SupabaseClient } from '@supabase/supabase-js';
import { anonClient, signedIn } from './helpers';
import { db, type Tx } from '@/lib/server/db';
import { createListingDraft, saveListingDraft } from '@/lib/server/listings';
import { createReport, dismissReports, listReportQueue, pauseReportedListing } from '@/lib/server/listing-reports';
import { setListingPaused } from '@/lib/server/listing-review';
import { approveRevision, getRevisionView, submitRevision } from '@/lib/server/listing-revisions';
import { deleteListingPhoto } from '@/lib/server/photos';
import { ListingDraftInput } from '@/lib/domain/listings';
import type { PanelViewer } from '@/lib/server/auth';

// "No coincide con las fotos" against dev (N5 3c; decisions of 2026-12-14). Decisions of the
// panel run in rolled-back transactions (audit_log is insert-only); the panel pause the Host
// has to work with is set directly by the owner connection.
const PERMISSION_DENIED = '42501';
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
let hostClient: SupabaseClient;
let reporterClient: SupabaseClient;
let hostId: string;
let reporterId: string;
let reporter2Id: string;
let reviewer: PanelViewer;
const created: string[] = [];
const host = () => ({ id: hostId, email: undefined });
const reporter = () => ({ id: reporterId, email: undefined });
const reporter2 = () => ({ id: reporter2Id, email: undefined });
const WHAT = 'La piscina de las fotos no existe.';

/** A published location of host1 with `photos` approved photos. */
async function published(photos = 5): Promise<string> {
  const draft = await createListingDraft(host(), { kind: 'location', typeKey: 'loft-o-estudio', primaryLocale: 'es', title: 'Reportada de prueba (RLS)' });
  if (!draft.ok) throw new Error(draft.error);
  created.push(draft.id);
  await saveListingDraft(
    host(),
    draft.id,
    ListingDraftInput.parse({ primaryLocale: 'es', titleEs: 'Reportada de prueba (RLS)', descriptionEs: 'Descripción.', hourlyPrice: '150', minHours: '3', capacity: '20' }),
    { zoneKey: 'wynwood', serviceZones: [], coversAllMiami: false, featureKeys: [], location: { address: '250 NW 23rd St, Miami', lat: 25.8005, lng: -80.1994 }, weeklyHours: [] },
  );
  for (let i = 0; i < photos; i++) {
    await owner.query('insert into public.listing_photos (id, listing_id, position, width, height) values (gen_random_uuid(), $1, $2, 10, 10)', [draft.id, i]);
  }
  await owner.query(`update public.listings set status = 'published', published_at = now() where id = $1`, [draft.id]);
  return draft.id;
}

const panelPause = (id: string) =>
  owner.query(`update public.listings set status = 'paused', panel_paused_at = now(), panel_pause_reason = 'Las fotos son de otro lugar.' where id = $1`, [id]);

const rows = async (tx: Tx, query: ReturnType<typeof sql>) => (await tx.execute(query)).rows as Record<string, unknown>[];

beforeAll(async () => {
  ({ client: hostClient, userId: hostId } = await signedIn('host1'));
  ({ client: reporterClient, userId: reporterId } = await signedIn('cliente1'));
  ({ userId: reporter2Id } = await signedIn('cliente2'));
  const { userId: soporteId } = await signedIn('soporte1');
  reviewer = { id: soporteId, email: undefined, role: 'soporte' };
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
});

afterAll(async () => {
  if (created.length) {
    await owner.query('delete from public.listing_reports where listing_id = any($1)', [created]);
    for (const table of ['listing_revisions', 'listing_photos', 'listing_locations', 'listing_service_zones', 'listing_feature_links', 'listing_weekly_hours', 'listing_calendar_blocks']) {
      await owner.query(`delete from public.${table} where listing_id = any($1)`, [created]);
    }
    await owner.query('delete from public.listings where id = any($1)', [created]);
  }
  await owner.end();
});

describe('reportar una publicación', () => {
  it('una persona con sesión reporta una publicada, una sola vez mientras esté abierto', async () => {
    const id = await published();
    expect(await createReport(reporter(), id, `  ${WHAT}  `)).toEqual({ ok: true });
    expect(await createReport(reporter(), id, 'Otra cosa que no coincide.')).toEqual({ ok: false, error: 'alreadyReported' });
    const saved = await owner.query('select description, status from public.listing_reports where listing_id = $1', [id]);
    expect(saved.rows).toEqual([{ description: WHAT, status: 'open' }]); // trimmed
  });

  it('pide la descripción, y no deja reportar lo propio ni lo que no es público', async () => {
    const id = await published();
    expect(await createReport(reporter(), id, 'corto')).toEqual({ ok: false, error: 'tooShort' });
    expect(await createReport(reporter(), id, 'a'.repeat(1001))).toEqual({ ok: false, error: 'tooLong' });
    expect(await createReport(host(), id, WHAT)).toEqual({ ok: false, error: 'ownListing' });
    await owner.query(`update public.listings set status = 'paused' where id = $1`, [id]);
    expect(await createReport(reporter(), id, WHAT)).toEqual({ ok: false, error: 'notFound' });
  });

  it('quien reporta lee los suyos; el Host y los anónimos no; nadie escribe desde el navegador', async () => {
    const id = await published();
    await createReport(reporter(), id, WHAT);

    const own = await reporterClient.from('listing_reports').select('description').eq('listing_id', id);
    expect(own.data).toEqual([{ description: WHAT }]);
    const hostView = await hostClient.from('listing_reports').select('id').eq('listing_id', id);
    expect(hostView.data).toEqual([]);
    const anon = await anonClient().from('listing_reports').select('id').eq('listing_id', id);
    expect(anon.error?.code).toBe(PERMISSION_DENIED);

    const insert = await reporterClient.from('listing_reports').insert({ listing_id: id, reporter_user_id: reporterId, description: WHAT });
    expect(insert.error?.code).toBe(PERMISSION_DENIED);
    const update = await reporterClient.from('listing_reports').update({ status: 'dismissed' }).eq('listing_id', id);
    expect(update.error?.code).toBe(PERMISSION_DENIED);
  });
});

describe('el panel atiende los reportes', () => {
  it('la cola agrupa por publicación', async () => {
    const id = await published();
    await createReport(reporter(), id, WHAT);
    await createReport(reporter2(), id, 'Las fotos son de otra casa.');
    const item = (await listReportQueue()).find((q) => q.listingId === id);
    expect(item).toMatchObject({ openReports: 2, title: 'Reportada de prueba (RLS)' });
  });

  it('descartar cierra los abiertos, avisa sin email a quien reportó y deja la bitácora', async () => {
    const id = await published();
    await createReport(reporter(), id, WHAT);
    await rolledBack(async (tx) => {
      expect(await dismissReports(reviewer, id, 'Coincide con las fotos.', tx)).toEqual({ ok: true, closed: 1 });
      const [report] = await rows(tx, sql`select status, resolution_reason, resolved_by from public.listing_reports where listing_id = ${id}`);
      expect(report).toEqual({ status: 'dismissed', resolution_reason: 'Coincide con las fotos.', resolved_by: reviewer.id });
      const notes = await rows(tx, sql`select kind from public.notifications where user_id = ${reporterId} and params->>'title' = 'Reportada de prueba (RLS)' and created_at > now() - interval '1 minute'`);
      expect(notes.map((n) => n.kind)).toContain('listing-report-reviewed');
      const emails = await rows(tx, sql`select 1 from public.email_outbox where to_user_id = ${reporterId} and created_at > now() - interval '1 minute' and props->>'kind' = 'listing-report-reviewed'`);
      expect(emails).toHaveLength(0);
      const audit = await rows(tx, sql`select action, reason from public.audit_log where entity_id = ${id}`);
      expect(audit).toEqual([{ action: 'listing.reports.dismiss', reason: 'Coincide con las fotos.' }]);
      // Nothing open anymore: neither a second dismissal nor a pause.
      expect(await dismissReports(reviewer, id, 'Otra vez.', tx)).toEqual({ ok: false, error: 'noOpenReports' });
      expect(await pauseReportedListing(reviewer, id, 'Pausa.', tx)).toEqual({ ok: false, error: 'noOpenReports' });
    });
  });

  it('pausar la saca del público, cierra todos los abiertos y avisa al Host con el motivo', async () => {
    const id = await published();
    await createReport(reporter(), id, WHAT);
    await createReport(reporter2(), id, 'Las fotos son de otra casa.');
    await rolledBack(async (tx) => {
      expect(await pauseReportedListing(reviewer, id, 'Las fotos son de otro lugar.', tx)).toEqual({ ok: true, closed: 2 });
      const [listing] = await rows(tx, sql`select status, panel_pause_reason, panel_paused_at is not null as paused from public.listings where id = ${id}`);
      expect(listing).toEqual({ status: 'paused', panel_pause_reason: 'Las fotos son de otro lugar.', paused: true });
      const reports = await rows(tx, sql`select distinct status from public.listing_reports where listing_id = ${id}`);
      expect(reports).toEqual([{ status: 'paused' }]);
      const hostEmail = await rows(tx, sql`select props->'params'->>'reason' as reason from public.email_outbox where to_user_id = ${hostId} and props->>'kind' = 'listing-paused-by-panel' and created_at > now() - interval '1 minute'`);
      expect(hostEmail).toEqual([{ reason: 'Las fotos son de otro lugar.' }]);
      expect(await pauseReportedListing(reviewer, id, 'Otra vez.', tx)).toEqual({ ok: false, error: 'cannotPause' });
    });
  });
});

describe('la publicación pausada por el panel vuelve solo por revisión', () => {
  it('el Host no la reanuda con el botón de siempre', async () => {
    const id = await published();
    await panelPause(id);
    expect(await setListingPaused(host(), id, 'resume')).toEqual({ ok: false, error: 'pausedByPanel' });
    // The Host reads the reason on their own row; the public doesn't see the listing.
    const own = await hostClient.from('listings').select('panel_pause_reason').eq('id', id);
    expect(own.data).toEqual([{ panel_pause_reason: 'Las fotos son de otro lugar.' }]);
    const pub = await anonClient().from('listings').select('id').eq('id', id);
    expect(pub.data).toEqual([]);
  });

  it('puede borrar fotos por debajo del mínimo, pero para enviarla necesita 5', async () => {
    const id = await published();
    await panelPause(id);
    const [first] = (await owner.query('select id from public.listing_photos where listing_id = $1 order by position limit 1', [id])).rows;
    expect(await deleteListingPhoto(host(), id, first.id)).toEqual({ ok: true });
    expect(await submitRevision(host(), id)).toEqual({ ok: false, error: 'tooFewPhotos' });
  });

  it('se envía a revisión sin cambios y, al aprobarse, se publica otra vez', async () => {
    const id = await published();
    await panelPause(id);
    expect(await submitRevision(host(), id)).toEqual({ ok: true });
    const view = await getRevisionView(id);
    expect(view).toMatchObject({ status: 'in_review', changed: [], newPhotos: 0 });

    await rolledBack(async (tx) => {
      expect(await approveRevision(reviewer, view!.id, 'Fotos verificadas.', tx)).toEqual({ ok: true });
      const [listing] = await rows(tx, sql`select status, panel_paused_at, panel_pause_reason from public.listings where id = ${id}`);
      expect(listing).toEqual({ status: 'published', panel_paused_at: null, panel_pause_reason: null });
      const emails = await rows(tx, sql`select 1 from public.email_outbox where to_user_id = ${hostId} and props->>'kind' = 'listing-reinstated' and created_at > now() - interval '1 minute'`);
      expect(emails).toHaveLength(1);
    });
  });
});
