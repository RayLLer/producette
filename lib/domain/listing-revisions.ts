import { MIN_PHOTOS, type ListingStatus } from './listings';

/**
 * Editing a published (or paused) listing — N3 part 4b, decisions of 2026-12-13:
 * - Applied immediately: price, hours, rules, included items, Instant Booking, capacity, parking,
 *   loading access, filming permits and COI.
 * - Reviewed first: title, description (and the primary language), the zone and exact address of
 *   a location, and the zones of a service. They wait in a pending change (listing_revisions)
 *   while the approved version stays visible.
 * - Photos: only new ones wait for review; deleting or reordering applies at once, as long as
 *   at least MIN_PHOTOS visible photos remain. The type never changes.
 */

export interface ReviewedFields {
  primaryLocale: 'es' | 'en';
  titleEs: string | null;
  titleEn: string | null;
  descriptionEs: string | null;
  descriptionEn: string | null;
  zoneKey: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  coversAllMiami: boolean;
  serviceZones: string[];
}

export type ReviewedGroup = 'texts' | 'location';

/** Published and paused listings follow these rules; drafts and rejected ones are edited freely. */
export function editsLive(status: ListingStatus): boolean {
  return status === 'published' || status === 'paused';
}

const norm = (v: string | null) => (v ?? '').trim();

/** Which reviewed groups differ between the live version and an edit. */
export function reviewedChanges(live: ReviewedFields, edit: ReviewedFields): ReviewedGroup[] {
  const groups: ReviewedGroup[] = [];
  const texts =
    live.primaryLocale !== edit.primaryLocale ||
    (['titleEs', 'titleEn', 'descriptionEs', 'descriptionEn'] as const).some((k) => norm(live[k]) !== norm(edit[k]));
  if (texts) groups.push('texts');
  const zones = (z: string[]) => [...z].sort().join(',');
  const location =
    live.zoneKey !== edit.zoneKey ||
    norm(live.address) !== norm(edit.address) ||
    live.lat !== edit.lat ||
    live.lng !== edit.lng ||
    live.coversAllMiami !== edit.coversAllMiami ||
    zones(live.serviceZones) !== zones(edit.serviceZones);
  if (location) groups.push('location');
  return groups;
}

// ── Pending change ───────────────────────────────────────────────────────────

/**
 * draft (the Host is preparing it) → in_review (sent) → approved (applied to the listing), or
 * back to draft when rejected, keeping what the Host wrote plus the reason. A draft can be
 * discarded by the Host.
 */
export type RevisionStatus = 'draft' | 'in_review' | 'approved' | 'discarded';
export type RevisionAction = 'submit' | 'approve' | 'reject' | 'discard';

const FROM: Record<RevisionAction, readonly RevisionStatus[]> = {
  submit: ['draft'],
  approve: ['in_review'],
  reject: ['in_review'],
  discard: ['draft'],
};

export function canChangeRevision(status: RevisionStatus, action: RevisionAction): boolean {
  return FROM[action].includes(status);
}

/** Deleting a photo never leaves a live listing with fewer than MIN_PHOTOS visible ones. */
export function canRemovePhoto(input: { live: boolean; approvedPhotos: number; removingApproved: boolean }): boolean {
  if (!input.live || !input.removingApproved) return true;
  return input.approvedPhotos - 1 >= MIN_PHOTOS;
}
