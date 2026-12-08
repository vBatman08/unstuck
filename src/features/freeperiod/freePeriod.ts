// Pure logic for the free-period question (SPEC Revision 8, section 4). No React, no clock reads.
import { clockToMin, weekdayOf } from '../../engine/time'
import type { AppState, ClockTime, ISODate } from '../../types'

type FreePeriodSettings = NonNullable<AppState['settings']['freePeriod']>

export const FREE_PERIOD_MIN = 65
/** The engine ends the day at 23:59. */
const LAST_MINUTE = 23 * 60 + 59
export const FREE_PERIOD_DEFAULT_TIME: ClockTime = '10:00'

/** Monday to Friday, not turned off, not answered today, and the day is not ended. */
export function shouldShowFreePeriod(state: AppState, today: ISODate): boolean {
  const wd = weekdayOf(today)
  if (wd < 1 || wd > 5) return false
  const fp = state.settings.freePeriod
  if (fp?.off === true || fp?.answered === today) return false
  return state.endedDay !== today
}

/** The time the field starts on: the last one used, else 10:00. */
export function startingTime(state: AppState): ClockTime {
  return state.settings.freePeriod?.time ?? FREE_PERIOD_DEFAULT_TIME
}

/** The study times a date has now: its own list, or the weekday's usual times. */
function blocksOn(state: AppState, date: ISODate): { start: ClockTime; minutes: number }[] {
  const own = state.dayBlocks[date]
  if (own) return own
  return state.weeklyBlocks.filter((w) => w.weekday === weekdayOf(date))
}

export type FreeTimeCheck = 'ok' | 'passed' | 'overlap' | 'toolate'

/** Can a 65-minute study time start at `time` today? `nowTime` is the current clock time. */
export function checkFreeTime(state: AppState, today: ISODate, nowTime: ClockTime, time: ClockTime, minutes = FREE_PERIOD_MIN): FreeTimeCheck {
  if (!/^\d{2}:\d{2}$/.test(time)) return 'toolate'
  const s = clockToMin(time)
  if (s < clockToMin(nowTime)) return 'passed'
  if (s + minutes > LAST_MINUTE) return 'toolate'
  const clash = blocksOn(state, today).some((b) => {
    const bs = clockToMin(b.start)
    return s < bs + b.minutes && bs < s + minutes
  })
  return clash ? 'overlap' : 'ok'
}

/**
 * Undo of "Yes": reset the day to the usual times only when removing the free-period block leaves
 * exactly those (so nothing else the student changed today is lost); otherwise just drop the block.
 */
export function undoDayStep(state: AppState, date: ISODate, blockId: string): 'reset' | 'remove' {
  const own = state.dayBlocks[date]
  if (!own) return 'remove'
  const key = (b: { start: ClockTime; minutes: number }) => `${b.start}|${b.minutes}`
  const sorted = (l: { start: ClockTime; minutes: number }[]) => l.map(key).sort((a, b) => clockToMin(a.split('|')[0]) - clockToMin(b.split('|')[0]) || a.localeCompare(b))
  const rest = sorted(own.filter((b) => b.id !== blockId))
  const usual = sorted(state.weeklyBlocks.filter((w) => w.weekday === weekdayOf(date)))
  return rest.length === usual.length && rest.every((k, i) => k === usual[i]) ? 'reset' : 'remove'
}

/** The free-period settings after Undo: what they were before, but the chosen time is kept. */
export function settingsAfterUndo(before: FreePeriodSettings | undefined, time: ClockTime): FreePeriodSettings {
  return { ...(before ?? {}), time }
}

export const FREE_TIME_ERRORS: Record<Exclude<FreeTimeCheck, 'ok'>, string> = {
  passed: 'That time has passed.',
  overlap: 'You already have study time then.',
  toolate: 'That time is too late in the day.',
}
