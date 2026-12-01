import 'server-only';
import { randomBytes } from 'node:crypto';
import { and, count, eq, isNull, sql } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { createClient } from '@/lib/supabase/server';
import { db, type Tx } from '@/lib/server/db';
import { accounts, legalAcceptances, profiles } from '@/lib/server/db/generated/schema';
import {
  REFERRAL_COOKIE,
  isReferralCode,
  parseReferralCookie,
  pickReferral,
  referralCodeFrom,
  type ReferralClick,
} from '@/lib/domain/referral';

/** A fresh code for a new Host profile (unique in the table; the caller retries on a clash). */
export function newReferralCode(): string {
  return referralCodeFrom(randomBytes(16));
}

export interface ReferringHost {
  userId: string;
  displayName: string | null;
}

/** The Host a code belongs to, if the code is valid and the account is active. */
export async function findHostByReferralCode(code: string, tx: Tx | typeof db = db): Promise<ReferringHost | null> {
  if (!isReferralCode(code)) return null;
  const [host] = await tx
    .select({ userId: profiles.userId, displayName: profiles.displayName })
    .from(profiles)
    .innerJoin(accounts, eq(accounts.id, profiles.userId))
    .where(and(eq(profiles.referralCode, code), eq(profiles.segment, 'host'), isNull(accounts.anonymizedAt)));
  return host ?? null;
}

/** The Host's own link, without language: the visitor's language decides (/r/<code>). */
export async function getMyReferralLink(hostUserId: string): Promise<string | null> {
  const [host] = await db
    .select({ code: profiles.referralCode })
    .from(profiles)
    .where(and(eq(profiles.userId, hostUserId), eq(profiles.segment, 'host')));
  if (!host?.code) return null;
  return `${process.env.NEXT_PUBLIC_SITE_URL}/r/${host.code}`;
}

/**
 * Ties a new account to the Host whose link it came from (alcance 62). Runs inside the first
 * onboarding transaction, before the acceptances are written: only then is the account "new".
 * Never overwrites an existing referred_by_host_id and never ties a Host to themselves.
 */
export async function applyReferral(tx: Tx, userId: string, clicks: ReferralClick[]): Promise<void> {
  if (clicks.length === 0) return;
  const [[account], [accepted]] = await Promise.all([
    tx
      .select({
        createdAtMs: sql<number>`(extract(epoch from ${accounts.createdAt}) * 1000)::float8`,
        referredBy: accounts.referredByHostId,
      })
      .from(accounts)
      .where(eq(accounts.id, userId))
      .for('update'),
    tx.select({ n: count() }).from(legalAcceptances).where(eq(legalAcceptances.userId, userId)),
  ]);
  if (!account) return;

  const code = pickReferral({
    clicks,
    accountCreatedAt: new Date(account.createdAtMs),
    firstOnboarding: (accepted?.n ?? 0) === 0,
    alreadyReferred: account.referredBy !== null,
  });
  if (!code) return;

  const host = await findHostByReferralCode(code, tx);
  if (!host || host.userId === userId) return;
  await tx
    .update(accounts)
    .set({ referredByHostId: host.userId })
    .where(and(eq(accounts.id, userId), isNull(accounts.referredByHostId)));
}

/**
 * The link clicks this browser and this account carry: the cookie set by /r/<code> (the last
 * link opened here) and the one saved at the email sign-up, in case the confirmation link is
 * opened in another browser. Both are only hints; applyReferral decides.
 */
export async function readReferralClicks(): Promise<ReferralClick[]> {
  const [cookieStore, supabase] = await Promise.all([cookies(), createClient()]);
  const clicks: ReferralClick[] = [];
  const fromCookie = parseReferralCookie(cookieStore.get(REFERRAL_COOKIE)?.value);
  if (fromCookie) clicks.push(fromCookie);
  const { data } = await supabase.auth.getClaims();
  const meta = data?.claims?.user_metadata as Record<string, unknown> | undefined;
  const fromSignUp = typeof meta?.referral === 'string' ? parseReferralCookie(meta.referral) : null;
  if (fromSignUp) clicks.push(fromSignUp);
  return clicks;
}

/** The cookie has done its job once the account exists and finished the onboarding. */
export async function clearReferralCookie(): Promise<void> {
  (await cookies()).delete(REFERRAL_COOKIE);
}
