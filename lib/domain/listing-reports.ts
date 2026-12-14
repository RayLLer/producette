import type { ListingStatus } from './listings';
import { editsLive } from './listing-revisions';

/**
 * "No coincide con las fotos" reports (N5 part 3c; decisions of 2026-12-14 in
 * docs/alcance-fase-1.md):
 * - Signed-in people only, about a published listing that is not theirs; one open report per
 *   person and listing, with a required description.
 * - Admin and soporte dismiss the open reports of a listing, or pause the listing; both with a
 *   reason, and pausing closes every open report of that listing. Reporters get a bell notice
 *   without the outcome; the Host only hears about it when the listing is paused.
 * - A listing paused by the panel can't be resumed with the Host's button: the Host fixes it and
 *   sends it to review, and it is published again when the panel approves that review.
 */

export const REPORT_DESCRIPTION_MIN = 10;
export const REPORT_DESCRIPTION_MAX = 1000;

export type ReportStatus = 'open' | 'dismissed' | 'paused';

export function reportDescriptionError(text: string): 'tooShort' | 'tooLong' | null {
  const length = text.trim().length;
  if (length < REPORT_DESCRIPTION_MIN) return 'tooShort';
  if (length > REPORT_DESCRIPTION_MAX) return 'tooLong';
  return null;
}

export type CanReport = 'ok' | 'ownListing' | 'notPublished' | 'alreadyReported';

export function canReport(input: { isOwner: boolean; listingStatus: ListingStatus; hasOpenReport: boolean }): CanReport {
  if (input.isOwner) return 'ownListing';
  if (input.listingStatus !== 'published') return 'notPublished';
  if (input.hasOpenReport) return 'alreadyReported';
  return 'ok';
}

export function canResolveReport(status: ReportStatus): boolean {
  return status === 'open';
}

interface PauseState {
  status: ListingStatus;
  /** panel_paused_at is set. */
  panelPaused: boolean;
}

/** Published, or paused by its Host (an older report may still be open), and not already paused by the panel. */
export function canPanelPause(input: PauseState): boolean {
  return (input.status === 'published' || input.status === 'paused') && !input.panelPaused;
}

export function canHostResume(input: PauseState): boolean {
  return input.status === 'paused' && !input.panelPaused;
}

/**
 * A live listing goes to review with reviewed changes or new photos. A listing paused by the panel
 * always can: the Host may have only deleted the photos that didn't match.
 */
export function revisionHasSomethingToReview(input: { changes: number; pendingPhotos: number; panelPaused: boolean }): boolean {
  return input.panelPaused || input.changes > 0 || input.pendingPhotos > 0;
}

/** Approving the review of a listing paused by the panel publishes it again. */
export function statusAfterRevisionApproval(input: PauseState): ListingStatus {
  return input.panelPaused ? 'published' : input.status;
}

/**
 * Deleting photos keeps MIN_PHOTOS visible on a live listing. Not while the panel has it paused:
 * it is hidden, the Host has to be able to replace the photos that didn't match, and the minimum
 * is checked when it is sent to review.
 */
export function photoMinimumApplies(input: PauseState): boolean {
  return editsLive(input.status) && !input.panelPaused;
}
