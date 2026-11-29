import 'server-only';
import { and, count, desc, eq, isNotNull, lte, sql } from 'drizzle-orm';
import { db } from '@/lib/server/db';
import { accounts, feeSettings, profiles } from '@/lib/server/db/generated/schema';
import { DEFAULT_FEE_SETTINGS, type FeeSettings } from '@/lib/domain/fees';
import { initialsFor } from '@/lib/domain/account-display';
import type { Viewer } from '@/lib/server/auth';

/** Rates in force (latest fee_settings row already effective). Public data: no session. */
export async function getCurrentFeeSettings(): Promise<FeeSettings> {
  const [row] = await db
    .select({
      providerBps: feeSettings.providerBps,
      clientBps: feeSettings.clientBps,
      founderBps: feeSettings.founderBps,
      referralBps: feeSettings.referralBps,
    })
    .from(feeSettings)
    .where(lte(feeSettings.effectiveFrom, sql`now()`))
    .orderBy(desc(feeSettings.effectiveFrom))
    .limit(1);
  return row ?? DEFAULT_FEE_SETTINGS;
}

/** Hosts that already got a founder number (shown as "X of 100" on public pages). */
export async function countFounders(): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(profiles)
    .where(and(eq(profiles.segment, 'host'), isNotNull(profiles.founderNumber)));
  return row?.n ?? 0;
}

export type AccountMode = 'client' | 'host';

/** What the top bar shows for a signed-in person. Minimal DTO for client components. */
export interface HeaderAccount {
  displayName: string | null;
  initials: string;
  activeMode: AccountMode;
  hasHostProfile: boolean;
}

export async function getHeaderAccount(viewer: Viewer): Promise<HeaderAccount> {
  const [[account], rows] = await Promise.all([
    db.select({ activeMode: accounts.activeMode }).from(accounts).where(eq(accounts.id, viewer.id)),
    db
      .select({ segment: profiles.segment, displayName: profiles.displayName })
      .from(profiles)
      .where(eq(profiles.userId, viewer.id)),
  ]);

  const hasHostProfile = rows.some((r) => r.segment === 'host');
  const displayName = rows.find((r) => r.segment === 'client')?.displayName ?? null;
  const activeMode: AccountMode = account?.activeMode === 'host' && hasHostProfile ? 'host' : 'client';
  return { displayName, initials: initialsFor(displayName, viewer.email), activeMode, hasHostProfile };
}

/** Sets the active mode. Host mode requires a Host profile; returns false otherwise. */
export async function setActiveMode(viewer: Viewer, mode: AccountMode): Promise<boolean> {
  if (mode === 'host') {
    const [host] = await db
      .select({ id: profiles.id })
      .from(profiles)
      .where(and(eq(profiles.userId, viewer.id), eq(profiles.segment, 'host')));
    if (!host) return false;
  }
  await db.update(accounts).set({ activeMode: mode }).where(eq(accounts.id, viewer.id));
  return true;
}
