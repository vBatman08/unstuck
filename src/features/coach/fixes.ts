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
