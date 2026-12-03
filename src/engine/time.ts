// Shared date/time helpers. Owned by the director. Pure: nothing here reads the clock
// except `nowLocal()`, which only the UI/store layer may call.
import type { ClockTime, ISODate, ISODateTime } from '../types'

const pad = (n: number) => String(n).padStart(2, '0')

/** Current local time as ISODateTime. UI/store only; never call from engine code. */
export function nowLocal(): ISODateTime {
  // Testing aid, same as the original planner's ?today= / ?now=: open the app with
  // ?now=2026-12-05T16:30 to pin the clock.
  if (typeof location !== 'undefined') {
    const pinned = new URLSearchParams(location.search).get('now')
    if (pinned && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(pinned)) return pinned
  }
  return fromDate(new Date())
}

export function fromDate(d: Date): ISODateTime {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Parse a local ISODate or ISODateTime into a Date (local time). */
export function toDate(s: ISODate | ISODateTime): Date {
  const [d, t = '00:00'] = s.split('T')
  const [y, m, day] = d.split('-').map(Number)
  const [hh, mm] = t.split(':').map(Number)
  return new Date(y, m - 1, day, hh, mm, 0, 0)
}

export const dateOf = (dt: ISODateTime): ISODate => dt.slice(0, 10)
export const timeOf = (dt: ISODateTime): ClockTime => dt.slice(11, 16)
export const at = (date: ISODate, time: ClockTime): ISODateTime => `${date}T${time}`

export function addDays(date: ISODate, n: number): ISODate {
  const d = toDate(date)
  d.setDate(d.getDate() + n)
  return fromDate(d).slice(0, 10)
}

export function addMinutes(dt: ISODateTime, n: number): ISODateTime {
  const d = toDate(dt)
  d.setMinutes(d.getMinutes() + n)
  return fromDate(d)
}

/** Whole calendar days from a to b (b − a). */
export function daysBetween(a: ISODate, b: ISODate): number {
  const ms = toDate(b.slice(0, 10)).getTime() - toDate(a.slice(0, 10)).getTime()
  return Math.round(ms / 86_400_000)
}

/** Minutes from a to b (b − a), by wall clock. */
export function minutesBetween(a: ISODateTime, b: ISODateTime): number {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / 60_000)
}

/** 0 = Sunday ... 6 = Saturday. */
export const weekdayOf = (date: ISODate): number => toDate(date).getDay()

export const clockToMin = (t: ClockTime): number => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}
export const minToClock = (m: number): ClockTime => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`

/** '45m', '1h', '1h 30m'. Negative values are formatted from their absolute value. */
export function fmtMin(min: number): string {
  const m = Math.abs(Math.round(min))
  const h = Math.floor(m / 60)
  const r = m % 60
  if (h === 0) return `${r}m`
  return r === 0 ? `${h}h` : `${h}h ${r}m`
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** 'Thu' */
export const fmtWeekday = (date: ISODate): string => DAYS[weekdayOf(date)]
/** 'Thu Dec 3' */
export function fmtDate(date: ISODate): string {
  const d = toDate(date)
  return `${DAYS[d.getDay()]} ${MONTHS[d.getMonth()]} ${d.getDate()}`
}
/** '9:00am', '11:59pm' */
export function fmtClock(t: ClockTime): string {
  const [h, m] = t.split(':').map(Number)
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)}${h < 12 ? 'am' : 'pm'}`
}
/** 'Thu 9:00am' */
export const fmtDue = (dt: ISODateTime): string => `${fmtWeekday(dateOf(dt))} ${fmtClock(timeOf(dt))}`

/** Relative day label against today: 'today', 'tomorrow', 'Thu', or 'Thu Dec 10' beyond a week. */
export function fmtRelDay(date: ISODate, today: ISODate): string {
  const n = daysBetween(today, date)
  if (n === 0) return 'today'
  if (n === 1) return 'tomorrow'
  if (n === -1) return 'yesterday'
  if (n > 1 && n < 7) return fmtWeekday(date)
  return fmtDate(date)
}

/** Countdown: 'in 3d 4h', 'in 5h 20m', 'in 12m', 'overdue'. */
export function fmtCountdown(minutes: number): string {
  if (minutes <= 0) return 'overdue'
  const d = Math.floor(minutes / 1440)
  const h = Math.floor((minutes % 1440) / 60)
  const m = minutes % 60
  if (d > 0) return h > 0 ? `in ${d}d ${h}h` : `in ${d}d`
  if (h > 0) return m > 0 ? `in ${h}h ${m}m` : `in ${h}h`
  return `in ${m}m`
}

let counter = 0
export function newId(): string {
  counter += 1
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.floor(Math.random() * 1e9).toString(36)
  return `${rand}${counter.toString(36)}`
}
