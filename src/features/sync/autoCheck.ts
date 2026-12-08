// Pure rule for automatic checks of a saved link: after one fails (not for a daily limit), wait before trying again.
import { MIN } from './schedule'

/** How long automatic checks stay away after one failed. A manual "Check Canvas now" always runs. */
export const FAIL_BACKOFF_MS = 6 * 60 * MIN

export interface AutoFailure {
  /** The saved link that failed. A different link is a fresh start. */
  url: string
  at: number
}

/** False while the last automatic check of this same link failed less than 6 hours ago. */
export function shouldAutoCheck(failure: AutoFailure | null | undefined, url: string | undefined, now: number): boolean {
  if (!failure || failure.url !== url) return true
  return now - failure.at >= FAIL_BACKOFF_MS
}
