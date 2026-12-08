// Remembers, for this page only (not saved), how much work "I'm done for today" moved to later.
// The recap reads it. Resuming the day clears it.
import type { ISODate } from '../../types'

let held: { date: ISODate; minutes: number } | null = null

export function setMovedToday(date: ISODate, minutes: number): void {
  held = minutes > 0 ? { date, minutes } : null
}

export function movedToday(date: ISODate): number {
  return held && held.date === date ? held.minutes : 0
}

export function clearMovedToday(): void {
  held = null
}

/** Minutes still planned for `date` in a schedule. */
export function stillPlanned(days: { date: ISODate; plannedMin: number }[], date: ISODate): number {
  return days.find((d) => d.date === date)?.plannedMin ?? 0
}
