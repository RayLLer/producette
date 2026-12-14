import 'server-only';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import { db } from '@/lib/server/db';
import { accounts, profiles } from '@/lib/server/db/generated/schema';
import type { Viewer } from '@/lib/server/auth';
import { searchListings, type ExploreCard } from '@/lib/server/explore';
import { initialsFor, publicHostName } from '@/lib/domain/account-display';
import { DEFAULT_FILTERS } from '@/lib/domain/explore';
import type { Locale } from '@/lib/domain/public-listing';

// Public profile of a Host (N5 part 3; alcance 416; docs/explorar.md → Perfil del Host). Public
// data, no session, the same visibility as the listings: identity verified, account not
// anonymized. Addressed by the id of the Host profile row, never by the account id.

/**
 * History shown on the profile. Bookings, cancellations and reviews arrive in N7–N11; until then
 * they are 0, which is also the truth (nothing has been booked yet). Replace with real queries in
 * those stages; the ranking (lib/server/ranking.ts → hostInputs) reads the same facts.
 */
export interface HostHistory {
  completedBookings: number;
  /** Host cancellations and no-shows in the last 6 months (the mark clients see). */
  cancellations6m: number;
  noShows6m: number;
  reviews: { count: number; average: number | null };
}

export interface PublicHostProfile {
  profileId: string;
  /** "Marcos L." (decision of 2026-12-14). */
  name: string | null;
  initials: string;
  /** In the language the Host wrote it (never translated). */
  bio: string | null;
  /** When they became a Host. */
  since: string;
  founderNumber: number | null;
  history: HostHistory;
  listings: ExploreCard[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Takes the Host's account id once N7–N11 add the queries (contracts, cancellations, reviews).
async function hostHistory(): Promise<HostHistory> {
  return { completedBookings: 0, cancellations6m: 0, noShows6m: 0, reviews: { count: 0, average: null } };
}

export async function getPublicHostProfile(profileId: string, locale: Locale, now = new Date()): Promise<PublicHostProfile | null> {
  if (!UUID.test(profileId)) return null;
  const [row] = await db
    .select({
      userId: profiles.userId,
      displayName: profiles.displayName,
      bio: profiles.bio,
      createdAt: profiles.createdAt,
      founderNumber: profiles.founderNumber,
    })
    .from(profiles)
    .innerJoin(accounts, eq(accounts.id, profiles.userId))
    .where(
      and(
        eq(profiles.id, profileId),
        eq(profiles.segment, 'host'),
        isNotNull(accounts.identityVerifiedAt),
        isNull(accounts.anonymizedAt),
      ),
    );
  if (!row) return null;

  const [history, result] = await Promise.all([
    hostHistory(),
    searchListings(DEFAULT_FILTERS, locale, now, { hostUserId: row.userId }),
  ]);
  const name = publicHostName(row.displayName);
  return {
    profileId,
    name,
    initials: initialsFor(name),
    bio: row.bio,
    since: row.createdAt,
    founderNumber: row.founderNumber,
    history,
    listings: result.cards,
  };
}

export interface MyHostProfile {
  profileId: string;
  /** Account name (edited in the Client "Mi perfil") and how clients see it. */
  accountName: string | null;
  publicName: string | null;
  bio: string | null;
}

/** The viewer's own Host profile, or null if they never activated Host mode. */
export async function getMyHostProfile(viewer: Viewer): Promise<MyHostProfile | null> {
  const [row] = await db
    .select({ id: profiles.id, displayName: profiles.displayName, bio: profiles.bio })
    .from(profiles)
    .where(and(eq(profiles.userId, viewer.id), eq(profiles.segment, 'host')));
  if (!row) return null;
  return { profileId: row.id, accountName: row.displayName, publicName: publicHostName(row.displayName), bio: row.bio };
}

/** "Sobre ti como Host": only the bio; the name is the account's. */
export async function updateMyHostBio(viewer: Viewer, bio: string | null): Promise<boolean> {
  const updated = await db
    .update(profiles)
    .set({ bio }) // updated_at by trigger
    .where(and(eq(profiles.userId, viewer.id), eq(profiles.segment, 'host')))
    .returning({ id: profiles.id });
  return updated.length > 0;
}
