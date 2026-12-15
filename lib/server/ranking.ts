import 'server-only';
import { and, asc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { db, type Tx } from '@/lib/server/db';
import { bookingRequests, listingFeatureLinks, listingPhotos, listingRankings, listings } from '@/lib/server/db/generated/schema';
import {
  DEFAULT_PLATFORM_MEAN,
  DEFAULT_PLATFORM_RESPONSE_RATE,
  REQUESTS_WINDOW_MONTHS,
  hasBothLanguages,
  rankingScore,
  type HostRankingInput,
} from '@/lib/domain/ranking';
import type { Job } from '@/lib/server/jobs/types';

// Ranking of listings (N5; docs/explorar.md → Ranking). Rules in lib/domain/ranking.ts; this
// file gathers the inputs, computes and stores one row per listing in listing_rankings (internal
// table: Explore orders on the server and never sends the score to the browser).

/** Listings ranked per batch, and batches per nightly run (the endpoint allows 60 s). */
export const RANKING_BATCH_SIZE = 500;
export const RANKING_MAX_BATCHES = 20;

type Conn = Tx | typeof db;

/**
 * Requests whose response window is over, in the last 12 months: answered (by a message, a quote
 * or declining), or expired without an answer. Open unanswered ones and those the Client withdrew
 * before an answer don't count yet. Answered on time = before the stored deadline.
 */
function requestCounts(now: Date) {
  const since = sql`${now.toISOString()}::timestamptz - make_interval(months => ${REQUESTS_WINDOW_MONTHS})`;
  return {
    where: and(
      sql`${bookingRequests.createdAt} >= ${since}`,
      or(sql`${bookingRequests.respondedAt} is not null`, and(eq(bookingRequests.status, 'expired'), eq(bookingRequests.expiredReason, 'no_response'))),
    ),
    received: sql<number>`count(*)::int`,
    answeredOnTime: sql<number>`(count(*) filter (where ${bookingRequests.respondedAt} <= ${bookingRequests.responseDueAt}))::int`,
  };
}

/**
 * The Host components. Requests answered within 24 h come from N6; reviews (N11), completed
 * bookings (N10), Host cancellations (N9) and no-shows (N10) do not exist yet: every Host starts
 * with no history there. Each stage fills its component here, over the windows in
 * lib/domain/ranking.ts.
 */
async function hostInputs(hostIds: readonly string[], conn: Conn, now: Date): Promise<Map<string, HostRankingInput>> {
  const counts = requestCounts(now);
  const rows = await conn
    .select({ hostUserId: bookingRequests.hostUserId, received: counts.received, answeredOnTime: counts.answeredOnTime })
    .from(bookingRequests)
    .where(and(inArray(bookingRequests.hostUserId, [...hostIds]), counts.where))
    .groupBy(bookingRequests.hostUserId);
  const byHost = new Map(rows.map((r) => [r.hostUserId, r]));
  return new Map(
    hostIds.map((id) => [
      id,
      {
        starsSum: 0,
        reviewCount: 0,
        requestsReceived: byHost.get(id)?.received ?? 0,
        requestsAnsweredOnTime: byHost.get(id)?.answeredOnTime ?? 0,
        completedBookings12m: 0,
        hostCancellations6m: 0,
        noShows6m: 0,
      },
    ]),
  );
}

/** Share of requests answered within 24 h on the whole platform; the default while it has none. */
async function platformResponseRate(conn: Conn, now: Date): Promise<number> {
  const counts = requestCounts(now);
  const [row] = await conn.select({ received: counts.received, answeredOnTime: counts.answeredOnTime }).from(bookingRequests).where(counts.where);
  return row && row.received > 0 ? row.answeredOnTime / row.received : DEFAULT_PLATFORM_RESPONSE_RATE;
}

/** Mean of every review on the platform; the default until reviews exist (N11). */
async function platformMean(): Promise<number> {
  return DEFAULT_PLATFORM_MEAN;
}

/** Computes and stores the ranking of the given listings. Returns how many it stored. */
export async function rankListings(ids: readonly string[], conn: Tx | typeof db = db, now = new Date()): Promise<number> {
  if (ids.length === 0) return 0;
  // Qualified by hand: in a single-table select Drizzle writes ${listings.id} as a bare "id",
  // which inside the subquery would resolve to the photo's own id.
  const approvedPhotos = sql<number>`(select count(*)::int from ${listingPhotos} p where p.listing_id = "listings"."id" and p.approved)`;
  const featureCount = sql<number>`(select count(*)::int from ${listingFeatureLinks} f where f.listing_id = "listings"."id")`;
  const rows = await conn
    .select({
      id: listings.id,
      hostUserId: listings.hostUserId,
      publishedAt: listings.publishedAt,
      titleEs: listings.titleEs,
      titleEn: listings.titleEn,
      descriptionEs: listings.descriptionEs,
      descriptionEn: listings.descriptionEn,
      rulesEs: listings.rulesEs,
      rulesEn: listings.rulesEn,
      dailyPriceCents: listings.dailyPriceCents,
      approvedPhotos,
      featureCount,
    })
    .from(listings)
    .where(inArray(listings.id, [...ids]));
  if (rows.length === 0) return 0;

  // One after the other: a transaction is one connection (no parallel queries on it).
  const hosts = await hostInputs([...new Set(rows.map((r) => r.hostUserId))], conn, now);
  const responseRate = await platformResponseRate(conn, now);
  const mean = await platformMean();
  const values = rows.map((r) => {
    const breakdown = rankingScore({
      host: hosts.get(r.hostUserId)!,
      listing: {
        publishedAt: r.publishedAt ? new Date(r.publishedAt) : null,
        completeness: {
          approvedPhotos: r.approvedPhotos,
          bothLanguages: hasBothLanguages(r),
          hasRules: Boolean(r.rulesEs?.trim() || r.rulesEn?.trim()),
          featureCount: r.featureCount,
          hasDailyPrice: r.dailyPriceCents !== null,
        },
      },
      platformMean: mean,
      platformResponseRate: responseRate,
      now,
    });
    return { listingId: r.id, score: breakdown.total.toFixed(2), components: breakdown, computedAt: now.toISOString() };
  });

  await conn
    .insert(listingRankings)
    .values(values)
    .onConflictDoUpdate({
      target: listingRankings.listingId,
      set: { score: sql`excluded.score`, components: sql`excluded.components`, computedAt: sql`excluded.computed_at` },
    });
  return values.length;
}

/**
 * Nightly: ranks every published listing whose ranking is older than this run (or missing), in
 * batches. Running it twice, or two runs at once, only rewrites the same values; whatever does
 * not fit in one run is picked up by the next.
 */
export async function rankPublishedListings(now = new Date()): Promise<number> {
  let total = 0;
  for (let batch = 0; batch < RANKING_MAX_BATCHES; batch++) {
    const due = await db
      .select({ id: listings.id })
      .from(listings)
      .leftJoin(listingRankings, eq(listingRankings.listingId, listings.id))
      .where(
        and(
          eq(listings.status, 'published'),
          or(isNull(listingRankings.computedAt), lt(listingRankings.computedAt, now.toISOString())),
        ),
      )
      .orderBy(asc(listings.id))
      .limit(RANKING_BATCH_SIZE);
    if (due.length === 0) break;
    total += await rankListings(
      due.map((d) => d.id),
      db,
      now,
    );
  }
  return total;
}

export const rankListingsJob: Job = {
  name: 'rank-listings',
  run: () => rankPublishedListings(),
};
