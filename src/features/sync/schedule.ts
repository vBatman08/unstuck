// Pure time arithmetic for Canvas checks. Everything takes epoch milliseconds, nothing reads the clock.

export const MIN = 60_000
/** On opening the app, check if the last check was longer ago than this. */
export const OPEN_GAP_MS = 30 * MIN
/** While the tab is visible, check this often. */
export const INTERVAL_MS = 60 * MIN

/** Over 30 minutes since the last check (or never checked): check when the app opens. */
export function dueOnOpen(last: number | undefined, now: number): boolean {
  return last === undefined || now - last > OPEN_GAP_MS
}

/** An hour or more since the last check (or never checked). */
export function dueHourly(last: number | undefined, now: number): boolean {
  return last === undefined || now - last >= INTERVAL_MS
}

/** Milliseconds until the next hourly check; 0 when it is already due. */
export function msUntilNext(last: number | undefined, now: number): number {
  return last === undefined ? 0 : Math.max(0, last + INTERVAL_MS - now)
}

/** The UTC day, which is what the relay's daily counter uses. */
export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10)
}

/** "just now", "12 minutes ago", "3 hours ago", "yesterday", "5 days ago". */
export function relativeTime(then: number, now: number): string {
  const diff = Math.max(0, now - then)
  if (diff < MIN) return 'just now'
  const mins = Math.floor(diff / MIN)
  if (mins < 60) return `${mins} ${mins === 1 ? 'minute' : 'minutes'} ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`
  const days = Math.floor(hours / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}
