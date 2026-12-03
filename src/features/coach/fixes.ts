// Pure wording helpers for coach fix actions.
import type { ISODate } from '../../types'
import { daysBetween, fmtDate, fmtMin, fmtWeekday } from '../../engine/time'

/** 'today', 'tomorrow', 'on Sun', 'on Sun Dec 20'. */
export function onDayLabel(date: ISODate, today: ISODate): string {
  const n = daysBetween(today, date)
  if (n === 0) return 'today'
  if (n === 1) return 'tomorrow'
  if (n > 1 && n < 7) return `on ${fmtWeekday(date)}`
  return `on ${fmtDate(date)}`
}

/** 'Added 1h on Sun' */
export function addedTimeText(minutes: number, date: ISODate, today: ISODate): string {
  return `Added ${fmtMin(minutes)} ${onDayLabel(date, today)}`
}

/** Split messages into the one always shown and the rest behind a disclosure. `max` caps the total. */
export function splitMessages<T>(messages: readonly T[], max?: number): { first: T | undefined; rest: T[] } {
  const capped = max === undefined ? messages : messages.slice(0, Math.max(0, max))
  return { first: capped[0], rest: capped.slice(1) }
}

/** '1 more thing needs attention', '2 more things need attention'. */
export function moreMessagesLabel(count: number): string {
  return count === 1 ? '1 more thing needs attention' : `${count} more things need attention`
}
