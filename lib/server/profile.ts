import 'server-only';
import { and, eq } from 'drizzle-orm';
import { db } from '@/lib/server/db';
import { accounts, profiles } from '@/lib/server/db/generated/schema';
import type { Viewer } from '@/lib/server/auth';

export interface MyAccount {
  displayName: string | null;
  bio: string | null;
  locale: 'es' | 'en';
  memberSince: string;
  hasHostProfile: boolean;
}

/** The viewer's own account and Client profile. Minimal DTO: no Stripe ids, no rates. */
export async function getMyAccount(viewer: Viewer): Promise<MyAccount> {
  const [[account], rows] = await Promise.all([
    db
      .select({ locale: accounts.preferredLocale, createdAt: accounts.createdAt })
      .from(accounts)
      .where(eq(accounts.id, viewer.id)),
    db
      .select({ segment: profiles.segment, displayName: profiles.displayName, bio: profiles.bio })
      .from(profiles)
      .where(eq(profiles.userId, viewer.id)),
  ]);
  const client = rows.find((r) => r.segment === 'client');

  return {
    displayName: client?.displayName ?? null,
    bio: client?.bio ?? null,
    locale: account?.locale === 'en' ? 'en' : 'es',
    memberSince: account?.createdAt ?? new Date().toISOString(),
    hasHostProfile: rows.some((r) => r.segment === 'host'),
  };
}

/**
 * Name and bio of the Client profile and the preferred language, in one transaction. The name is
 * the account's: the Host profile takes the same one (its public pages show "Marcos L."); each
 * profile keeps its own bio.
 */
export async function updateMyClientProfile(
  viewer: Viewer,
  input: { displayName: string; bio: string | null; locale: 'es' | 'en' },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(profiles)
      .set({ displayName: input.displayName, bio: input.bio })
      .where(and(eq(profiles.userId, viewer.id), eq(profiles.segment, 'client')));
    await tx
      .update(profiles)
      .set({ displayName: input.displayName })
      .where(and(eq(profiles.userId, viewer.id), eq(profiles.segment, 'host')));
    await tx.update(accounts).set({ preferredLocale: input.locale }).where(eq(accounts.id, viewer.id));
  });
}
