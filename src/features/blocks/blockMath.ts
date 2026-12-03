// Pure helpers for time blocks: range text, validation, presets. No DOM, no clock.
import { clockToMin, fmtClock, minToClock } from '../../engine/time'
import type { ClockTime, WeeklyBlock } from '../../types'

/** Last minute of the day a block may reach (the engine clamps to this too). */
export const DAY_END_MIN = 23 * 60 + 59

export interface Span {
  start: ClockTime
  minutes: number
}

/** '4:00pm-6:00pm' */
export function fmtRange(b: Span): string {
  return `${fmtClock(b.start)}-${fmtClock(minToClock(Math.min(clockToMin(b.start) + b.minutes, DAY_END_MIN)))}`
}

export type BlockCheck = { ok: true; start: ClockTime; minutes: number } | { ok: false; error: string }

/** Validate a start and end the user typed against the other blocks of the same day or weekday. */
export function checkBlock(others: (Span & { id?: string })[], start: ClockTime, end: ClockTime, ignoreId?: string): BlockCheck {
  if (!start || !end) return { ok: false, error: 'Choose a start time and an end time.' }
  const s = clockToMin(start)
  const e = clockToMin(end)
  if (e <= s) return { ok: false, error: 'The end time needs to be after the start time.' }
  const hit = others.find((o) => (ignoreId === undefined || o.id !== ignoreId) && s < clockToMin(o.start) + o.minutes && clockToMin(o.start) < e)
  if (hit) return { ok: false, error: `That overlaps the block at ${fmtRange(hit)}. Pick a time outside it.` }
  return { ok: true, start, minutes: e - s }
}

export interface Preset {
  id: string
  label: string
  weekdays: number[]
  start: ClockTime
  minutes: number
}

export const PRESETS: Preset[] = [
  { id: 'after-school', label: 'After school, 4-6pm on school days', weekdays: [1, 2, 3, 4, 5], start: '16:00', minutes: 120 },
  { id: 'evenings', label: 'Evenings, 7-9pm on school days', weekdays: [1, 2, 3, 4, 5], start: '19:00', minutes: 120 },
  { id: 'weekend', label: 'Weekend mornings, 10am-12pm', weekdays: [6, 0], start: '10:00', minutes: 120 },
]

/** Blocks a preset would add: skips identical blocks and anything that would overlap an existing one. */
export function presetAdditions(existing: WeeklyBlock[], preset: Preset): { weekday: number; start: ClockTime; minutes: number }[] {
  const out: { weekday: number; start: ClockTime; minutes: number }[] = []
  const s = clockToMin(preset.start)
  for (const weekday of preset.weekdays) {
    const clash = existing.some((w) => w.weekday === weekday && s < clockToMin(w.start) + w.minutes && clockToMin(w.start) < s + preset.minutes)
    if (!clash) out.push({ weekday, start: preset.start, minutes: preset.minutes })
  }
  return out
}

/** Monday-first order of weekday numbers. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]
export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
