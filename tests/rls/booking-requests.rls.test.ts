import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from 'pg';
import { sql } from 'drizzle-orm';
import type { SupabaseClient } from '@supabase/supabase-js';
import { anonClient, signedIn } from './helpers';
import { db, type Tx } from '@/lib/server/db';
import { createListingDraft, saveListingDraft } from '@/lib/server/listings';
import { createBookingRequest, declineRequest, expireBookingRequests, withdrawRequest } from '@/lib/server/booking-requests';
import { rankListings } from '@/lib/server/ranking';
import { deadlineScale } from '@/lib/server/deadline-scale';
import { ListingDraftInput } from '@/lib/domain/listings';
import { adjustedResponseRate, RANKING_WEIGHTS } from '@/lib/domain/ranking';
import { addDays, calendarDateIn, wallClockToInstant } from '@/lib/domain/time-zone';

// Booking requests against dev (N6 part 1; decisions of 2026-12-15). The rules run in rolled-back
// transactions where host1 is verified for the moment (the public pages need it), so nothing
// stays in dev; what the browser may read is checked on rows inserted by the owner connection.
const PERMISSION_DENIED = '42501';
const HOUR = 3_600_000;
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
let clientClient: SupabaseClient;
let otherClient: SupabaseClient;
let hostId: string;
let clientId: string;
let otherId: string;
let listingId: string;
const created: string[] = [];
const host = () => ({ id: hostId, email: undefined });
const client = () => ({ id: clientId, email: undefined });
const other = () => ({ id: otherId, email: undefined });

// A week ahead in Miami; the listing is open every day from 08:00 to 20:00.
const now = new Date();
const day = addDays(calendarDateIn(now), 7);
const at = (hhmm: string, date = day) => {
  const [h, m] = hhmm.split(':').map(Number);
  return wallClockToInstant(date, h! * 60 + m!);
};
const ask = (over: Partial<{ start: Date; hours: number; people: number; productionTypeKey: string; listingId: string }> = {}) => ({
  listingId,
  start: at('10:00'),
  hours: 4,
  people: 10,
  productionTypeKey: 'fotografia',
  ...over,
});
const verifyHost = (tx: Tx) => tx.execute(sql`update public.accounts set identity_verified_at = now() where id = ${hostId}`);
const rows = async (tx: Tx, query: ReturnType<typeof sql>) => (await tx.execute(query)).rows as Record<string, unknown>[];

async function publishedListing(): Promise<string> {
  const draft = await createListingDraft(host(), { kind: 'location', typeKey: 'loft-o-estudio', primaryLocale: 'es', title: 'Solicitudes de prueba (RLS)' });
  if (!draft.ok) throw new Error(draft.error);
  created.push(draft.id);
  await saveListingDraft(
    host(),
    draft.id,
    ListingDraftInput.parse({ primaryLocale: 'es', titleEs: 'Solicitudes de prueba (RLS)', descriptionEs: 'Descripción.', hourlyPrice: '150', minHours: '3', capacity: '20' }),
    {
      zoneKey: 'wynwood',
      serviceZones: [],
      coversAllMiami: false,
      featureKeys: [],
      location: { address: '250 NW 23rd St, Miami', lat: 25.8005, lng: -80.1994 },
      weeklyHours: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, startMinute: 8 * 60, durationMinutes: 12 * 60 })),
    },
  );
  await owner.query(`update public.listings set status = 'published', published_at = now() where id = $1`, [draft.id]);
  return draft.id;
}

/** A committed request inserted by the owner (bypasses the rules), for the RLS checks. */
async function insertedRequest(): Promise<{ id: string; conversationId: string }> {
  const conv = await owner.query(
    `insert into public.conversations (client_user_id, host_user_id) values ($1, $2)
     on conflict (client_user_id, host_user_id) do update set last_activity_at = now() returning id`,
    [clientId, hostId],
  );
  const req = await owner.query(
    `insert into public.booking_requests (conversation_id, listing_id, client_user_id, host_user_id, starts_at, ends_at, people, production_type_key, response_due_at)
     values ($1, $2, $3, $4, $5, $6, 8, 'fotografia', now() + interval '24 hours') returning id`,
    [conv.rows[0].id, listingId, clientId, hostId, at('09:00').toISOString(), at('12:00').toISOString()],
  );
  return { id: req.rows[0].id, conversationId: conv.rows[0].id };
}

beforeAll(async () => {
  ({ client: hostClient, userId: hostId } = await signedIn('host1'));
  ({ client: clientClient, userId: clientId } = await signedIn('cliente1'));
  ({ client: otherClient, userId: otherId } = await signedIn('cliente2'));
  owner = new Client({ connectionString: process.env.DATABASE_URL });
  await owner.connect();
  listingId = await publishedListing();
});

afterAll(async () => {
  if (created.length) {
    await owner.query('delete from public.booking_requests where listing_id = any($1)', [created]);
    await owner.query(
      `delete from public.conversations c where c.client_user_id = $1 and c.host_user_id = $2
         and not exists (select 1 from public.booking_requests r where r.conversation_id = c.id)
         and not exists (select 1 from public.messages m where m.conversation_id = c.id)`,
      [clientId, hostId],
    );
    for (const table of ['listing_photos', 'listing_locations', 'listing_weekly_hours', 'listing_calendar_blocks', 'listing_rankings']) {
      await owner.query(`delete from public.${table} where listing_id = any($1)`, [created]);
    }
    await owner.query('delete from public.listings where id = any($1)', [created]);
  }
  await owner.end();
});

describe('enviar una solicitud', () => {
  it('queda abierta con su plazo de 24 h, abre la conversación de la pareja y avisa al Host', async () => {
    const result = await rolledBack(async (tx) => {
      await verifyHost(tx);
      const sent = await createBookingRequest(client(), ask(), tx, now);
      const again = await createBookingRequest(client(), ask({ start: at('15:00') }), tx, now);
      const saved = sent.ok
        ? await rows(tx, sql`select status, people, production_type_key, response_due_at, conversation_id from public.booking_requests where id = ${sent.id}`)
        : [];
      const conversations = await rows(tx, sql`select id from public.conversations where client_user_id = ${clientId} and host_user_id = ${hostId}`);
      const notes = await rows(tx, sql`select n.kind, n.link, n.params, (select count(*)::int from public.email_outbox e where e.dedupe_key = 'notification/' || n.id) as emails
        from public.notifications n where n.user_id = ${hostId} and n.kind = 'booking-request-received' order by n.created_at desc limit 1`);
      return { sent, again, saved, conversations, notes };
    });
    expect(result.sent.ok).toBe(true);
    expect(result.again).toEqual({ ok: false, error: 'alreadyRequested' }); // one open request per listing
    expect(result.saved[0]).toMatchObject({ status: 'open', people: 10, production_type_key: 'fotografia' });
    expect(new Date(result.saved[0]!.response_due_at as string).getTime()).toBe(now.getTime() + Math.round(24 * deadlineScale * HOUR));
    expect(result.conversations).toHaveLength(1);
    expect(result.saved[0]!.conversation_id).toBe(result.conversations[0]!.id);
    expect(result.notes[0]).toMatchObject({ kind: 'booking-request-received', emails: 1, params: { title: 'Solicitudes de prueba (RLS)' } });
    expect(result.notes[0]!.link).toMatch(/^\/host\/requests\//);
  });

  it('dos solicitudes a publicaciones distintas del mismo Host van a la misma conversación', async () => {
    const second = await publishedListing();
    const conversations = await rolledBack(async (tx) => {
      await verifyHost(tx);
      const a = await createBookingRequest(client(), ask(), tx, now);
      const b = await createBookingRequest(client(), ask({ listingId: second }), tx, now);
      if (!a.ok || !b.ok) throw new Error('not sent');
      return rows(tx, sql`select distinct conversation_id from public.booking_requests where id in (${a.id}, ${b.id})`);
    });
    expect(conversations).toHaveLength(1);
  });

  it('aplica las reglas: lo propio, Host sin verificar, antelación, horario, personas y tipo', async () => {
    const results = await rolledBack(async (tx) => {
      const unverified = await createBookingRequest(client(), ask(), tx, now);
      await verifyHost(tx);
      await tx.execute(
        sql`insert into public.listing_calendar_blocks (listing_id, kind, starts_at, ends_at, blocked_until) values (${listingId}, 'manual', ${at('16:00').toISOString()}, ${at('18:00').toISOString()}, ${at('18:00').toISOString()})`,
      );
      const tomorrow = addDays(calendarDateIn(now), 1);
      return {
        unverified,
        own: await createBookingRequest(host(), ask(), tx, now),
        tooSoon: await createBookingRequest(client(), ask({ start: at('10:00', tomorrow) }), tx, now),
        tooFar: await createBookingRequest(client(), ask({ start: at('10:00', addDays(calendarDateIn(now), 120)) }), tx, now),
        closed: await createBookingRequest(client(), ask({ start: at('18:00') }), tx, now), // 18:00–22:00, closes at 20:00
        blocked: await createBookingRequest(client(), ask({ start: at('15:00') }), tx, now),
        shortHours: await createBookingRequest(client(), ask({ hours: 2 }), tx, now),
        people: await createBookingRequest(client(), ask({ people: 21 }), tx, now),
        type: await createBookingRequest(client(), ask({ productionTypeKey: 'no-existe' }), tx, now),
      };
    });
    expect(results).toEqual({
      unverified: { ok: false, error: 'notBookable' },
      own: { ok: false, error: 'ownListing' },
      tooSoon: { ok: false, error: 'tooSoon' },
      tooFar: { ok: false, error: 'tooFar' },
      closed: { ok: false, error: 'notFree' },
      blocked: { ok: false, error: 'notFree' },
      shortHours: { ok: false, error: 'duration' },
      people: { ok: false, error: 'people' },
      type: { ok: false, error: 'productionType' },
    });
  });
});

describe('quién lee las solicitudes (RLS)', () => {
  it('el Cliente y el Host la leen; otra persona y los anónimos no', async () => {
    const { id, conversationId } = await insertedRequest();
    try {
      const mine = await clientClient.from('booking_requests').select('id').eq('id', id);
      const hosts = await hostClient.from('booking_requests').select('id').eq('id', id);
      const others = await otherClient.from('booking_requests').select('id').eq('id', id);
      const anon = await anonClient().from('booking_requests').select('id').eq('id', id);
      expect(mine.data).toEqual([{ id }]);
      expect(hosts.data).toEqual([{ id }]);
      expect(others.data).toEqual([]);
      expect(anon.error?.code).toBe(PERMISSION_DENIED);

      expect((await clientClient.from('conversations').select('id').eq('id', conversationId)).data).toEqual([{ id: conversationId }]);
      expect((await hostClient.from('conversations').select('id').eq('id', conversationId)).data).toEqual([{ id: conversationId }]);
      expect((await otherClient.from('conversations').select('id').eq('id', conversationId)).data).toEqual([]);
    } finally {
      await owner.query('delete from public.booking_requests where id = $1', [id]);
    }
  });

  it('nadie escribe solicitudes ni conversaciones desde el navegador', async () => {
    const { id, conversationId } = await insertedRequest();
    try {
      const insert = await clientClient.from('booking_requests').insert({
        conversation_id: conversationId,
        listing_id: listingId,
        client_user_id: clientId,
        host_user_id: hostId,
        starts_at: at('13:00').toISOString(),
        ends_at: at('16:00').toISOString(),
        people: 2,
        production_type_key: 'fotografia',
        response_due_at: new Date(Date.now() + 24 * HOUR).toISOString(),
      });
      const decline = await hostClient.from('booking_requests').update({ status: 'declined' }).eq('id', id);
      const newConversation = await otherClient.from('conversations').insert({ client_user_id: otherId, host_user_id: hostId });
      expect(insert.error?.code).toBe(PERMISSION_DENIED);
      expect(decline.error?.code).toBe(PERMISSION_DENIED);
      expect(newConversation.error?.code).toBe(PERMISSION_DENIED);
    } finally {
      await owner.query('delete from public.booking_requests where id = $1', [id]);
    }
  });

  it('los tipos de producción son públicos', async () => {
    const { data } = await anonClient().from('production_types').select('key').eq('active', true);
    expect(data?.map((r) => r.key)).toContain('fotografia');
  });
});

describe('declinar y retirar', () => {
  it('el Host declina (cuenta como respuesta) y el Cliente recibe aviso con email', async () => {
    const { id } = await insertedRequest();
    try {
      const result = await rolledBack(async (tx) => {
        const wrongSide = await declineRequest(client(), id, tx, now);
        const outsider = await withdrawRequest(other(), id, tx, now);
        const declined = await declineRequest(host(), id, tx, now);
        const twice = await declineRequest(host(), id, tx, now);
        const saved = await rows(tx, sql`select status, responded_at is not null as answered, closed_at is not null as closed from public.booking_requests where id = ${id}`);
        const notes = await rows(tx, sql`select (select count(*)::int from public.email_outbox e where e.dedupe_key = 'notification/' || n.id) as emails
          from public.notifications n where n.user_id = ${clientId} and n.kind = 'booking-request-declined' order by n.created_at desc limit 1`);
        return { wrongSide, outsider, declined, twice, saved, notes };
      });
      expect(result.wrongSide).toEqual({ ok: false, error: 'notFound' });
      expect(result.outsider).toEqual({ ok: false, error: 'notFound' });
      expect(result.declined).toEqual({ ok: true });
      expect(result.twice).toEqual({ ok: false, error: 'closed' });
      expect(result.saved).toEqual([{ status: 'declined', answered: true, closed: true }]);
      expect(result.notes).toEqual([{ emails: 1 }]);
    } finally {
      await owner.query('delete from public.booking_requests where id = $1', [id]);
    }
  });

  it('el Cliente retira la suya; pasado el plazo sin respuesta ya no se puede cerrar', async () => {
    const { id } = await insertedRequest();
    try {
      const result = await rolledBack(async (tx) => {
        const late = await withdrawRequest(client(), id, tx, new Date(now.getTime() + 25 * HOUR));
        const withdrawn = await withdrawRequest(client(), id, tx, now);
        const saved = await rows(tx, sql`select status, responded_at from public.booking_requests where id = ${id}`);
        return { late, withdrawn, saved };
      });
      expect(result.late).toEqual({ ok: false, error: 'closed' });
      expect(result.withdrawn).toEqual({ ok: true });
      expect(result.saved).toEqual([{ status: 'withdrawn', responded_at: null }]);
    } finally {
      await owner.query('delete from public.booking_requests where id = $1', [id]);
    }
  });
});

describe('vencimiento (sweep)', () => {
  it('sin respuesta a las 24 h vence y avisa a los dos; respondida, vence al llegar su fecha y sin avisos', async () => {
    const unanswered = await insertedRequest();
    const second = await publishedListing();
    const answered = await owner.query(
      `insert into public.booking_requests (conversation_id, listing_id, client_user_id, host_user_id, starts_at, ends_at, people, production_type_key, response_due_at, responded_at)
       values ($1, $2, $3, $4, $5, $6, 8, 'fotografia', now() + interval '24 hours', now()) returning id`,
      [unanswered.conversationId, second, clientId, hostId, at('13:00').toISOString(), at('16:00').toISOString()],
    );
    const answeredId = answered.rows[0].id as string;
    try {
      const result = await rolledBack(async (tx) => {
        const early = await expireBookingRequests(now, tx);
        const afterDeadline = new Date(Date.now() + 25 * HOUR);
        await expireBookingRequests(afterDeadline, tx);
        const mid = await rows(tx, sql`select id, status, expired_reason from public.booking_requests where id in (${unanswered.id}, ${answeredId}) order by starts_at`);
        const notes = await rows(tx, sql`select kind from public.notifications where created_at >= ${now.toISOString()}::timestamptz - interval '1 minute'
          and kind in ('booking-request-expired', 'booking-request-missed') and params->>'title' = 'Solicitudes de prueba (RLS)' order by kind`);
        await expireBookingRequests(new Date(at('13:00').getTime() + HOUR), tx);
        const last = await rows(tx, sql`select status, expired_reason from public.booking_requests where id = ${answeredId}`);
        const again = await expireBookingRequests(new Date(at('13:00').getTime() + HOUR), tx);
        return { early, mid, notes, last, again };
      });
      expect(result.mid).toEqual([
        { id: unanswered.id, status: 'expired', expired_reason: 'no_response' },
        { id: answeredId, status: 'open', expired_reason: null },
      ]);
      expect(result.notes.map((n) => n.kind)).toEqual(['booking-request-expired', 'booking-request-missed']);
      expect(result.last).toEqual([{ status: 'expired', expired_reason: 'date_passed' }]);
      expect(result.again).toBe(0); // nothing left for those two
    } finally {
      await owner.query('delete from public.booking_requests where id = any($1)', [[unanswered.id, answeredId]]);
    }
  });
});

describe('ranking: respuesta en 24 h', () => {
  it('usa las solicitudes del Host con el ajuste bayesiano sobre la tasa de la plataforma', async () => {
    const { conversationId } = await insertedRequest().then(async (r) => {
      await owner.query('delete from public.booking_requests where id = $1', [r.id]);
      return r;
    });
    const result = await rolledBack(async (tx) => {
      // Host1: one answered on time and one expired without an answer.
      await tx.execute(sql`insert into public.booking_requests (conversation_id, listing_id, client_user_id, host_user_id, starts_at, ends_at, people, production_type_key, response_due_at, responded_at, status, closed_at)
        values (${conversationId}, ${listingId}, ${clientId}, ${hostId}, ${at('09:00').toISOString()}, ${at('12:00').toISOString()}, 2, 'fotografia', now(), now() - interval '1 hour', 'declined', now())`);
      await tx.execute(sql`insert into public.booking_requests (conversation_id, listing_id, client_user_id, host_user_id, starts_at, ends_at, people, production_type_key, response_due_at, status, expired_reason, closed_at)
        values (${conversationId}, ${listingId}, ${clientId}, ${hostId}, ${at('13:00').toISOString()}, ${at('16:00').toISOString()}, 2, 'fotografia', now() - interval '1 hour', 'expired', 'no_response', now())`);
      const [platform] = await rows(tx, sql`select count(*)::int as received, (count(*) filter (where responded_at <= response_due_at))::int as on_time
        from public.booking_requests where created_at >= now() - interval '12 months' and (responded_at is not null or (status = 'expired' and expired_reason = 'no_response'))`);
      const [mine] = await rows(tx, sql`select count(*)::int as received, (count(*) filter (where responded_at <= response_due_at))::int as on_time
        from public.booking_requests where host_user_id = ${hostId} and created_at >= now() - interval '12 months' and (responded_at is not null or (status = 'expired' and expired_reason = 'no_response'))`);
      await rankListings([listingId], tx);
      const [ranking] = await rows(tx, sql`select components from public.listing_rankings where listing_id = ${listingId}`);
      return { platform, mine, ranking };
    });
    const platformRate = Number(result.platform!.on_time) / Number(result.platform!.received);
    const expected = RANKING_WEIGHTS.response * adjustedResponseRate({ answeredOnTime: Number(result.mine!.on_time), received: Number(result.mine!.received), platformRate });
    expect(Number(result.mine!.received)).toBeGreaterThanOrEqual(2);
    expect((result.ranking!.components as { response: number }).response).toBeCloseTo(expected, 2);
  });
});
