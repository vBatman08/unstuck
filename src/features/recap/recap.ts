// End-of-day recap (SPEC Revision 8, 5c). Pure: no React, no clock reads.
import { at, dateOf, fmtClock, fmtMin, fmtRelDay } from '../../engine/time'
import { doneToday } from '../today/logic'
import type { AppState, Allocation, ClockTime, ISODate, ISODateTime, Reminder, Schedule } from '../../types'

export const DEFAULT_RECAP_TIME: ClockTime = '20:30'
const MAX_TITLES = 5
const MAX_TOMORROW_ITEMS = 3

export interface Recap {
  today: ISODate
  done: { count: number; minutes: number; titles: string[]; /** Titles beyond the first 5. */ more: number }
  pushed: { minutes: number; titles: string[] }
  /** Minutes moved to later by "I'm done for today" (0 when none). */
  moved: number
  /** The next day after today that has work planned. */
  next?: { date: ISODate; plannedMin: number; firstStart?: ClockTime; items: string[] }
}

function unique(list: string[]): string[] {
  return [...new Set(list)]
}

function allocationTitle(state: AppState, a: Allocation): string | undefined {
  if (a.kind === 'homework') {
    const c = state.courses.find((x) => x.id === a.courseId)
    return c ? `${c.name} homework` : 'Homework'
  }
  return state.tasks.find((t) => t.id === a.taskId)?.title
}

export function buildRecap(state: AppState, schedule: Schedule, today: ISODate, moved = 0): Recap {
  const items = doneToday(state, today).filter((i) => !i.nothingAssigned)
  const doneTitles = unique(items.map((i) => (i.kind === 'homework' ? `${i.courseName ?? ''} homework`.trim() : i.title)))
  const done = {
    count: items.length,
    minutes: items.reduce((n, i) => n + i.minutes, 0),
    titles: doneTitles.slice(0, MAX_TITLES),
    more: Math.max(0, doneTitles.length - MAX_TITLES),
  }

  const pushedEntries = state.pushLog.filter((e) => e.date === today)
  const pushedTitles = unique(
    pushedEntries.flatMap((e) => {
      if (e.homeworkCourseId !== undefined) {
        const c = state.courses.find((x) => x.id === e.homeworkCourseId)
        return [c ? `${c.name} homework` : 'Homework']
      }
      const t = state.tasks.find((x) => x.chunks.some((c) => c.id === e.chunkId))
      return t ? [t.title] : []
    }),
  )
  const pushed = { minutes: pushedEntries.reduce((n, e) => n + e.minutes, 0), titles: pushedTitles.slice(0, MAX_TITLES) }

  const day = schedule.days.find((d) => d.date > today && d.plannedMin > 0)
  let next: Recap['next']
  if (day) {
    const allocs = day.blocks.flatMap((b) => b.allocations).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))
    next = {
      date: day.date,
      plannedMin: day.plannedMin,
      firstStart: allocs[0]?.start,
      items: unique(allocs.flatMap((a) => allocationTitle(state, a) ?? [])).slice(0, MAX_TOMORROW_ITEMS),
    }
  }
  return { today, done, pushed, moved: moved > 0 ? Math.round(moved) : 0, next }
}

/** "Tomorrow", "Thu", "Thu Dec 10". */
export function nextDayLabel(date: ISODate, today: ISODate): string {
  const l = fmtRelDay(date, today)
  return l.charAt(0).toUpperCase() + l.slice(1)
}

/** One or two short sentences for the notification. */
export function recapBody(r: Recap): string {
  const first =
    r.done.count === 0
      ? 'Nothing checked off today.'
      : `${r.done.count} done${r.done.minutes > 0 ? `, ${fmtMin(r.done.minutes)}` : ''}.`
  if (!r.next) return first
  const start = r.next.firstStart ? `, first at ${fmtClock(r.next.firstStart)}` : ''
  return `${first} ${nextDayLabel(r.next.date, r.today)}: ${fmtMin(r.next.plannedMin)} planned${start}.`
}

export function recapReminder(state: AppState, schedule: Schedule, now: ISODateTime): Reminder | null {
  if (state.settings.reminders.recap === false) return null
  const today = dateOf(now)
  if (state.endedDay === today) return null
  const time = state.settings.recapTime ?? DEFAULT_RECAP_TIME
  const when = at(today, time)
  if (when <= now) return null
  const recap = buildRecap(state, schedule, today)
  const planned = schedule.days.find((d) => d.date === today)?.plannedMin ?? 0
  if (recap.done.count === 0 && planned === 0) return null
  return { at: when, kind: 'recap', title: "Today's recap", body: recapBody(recap), tag: `recap:${today}`, url: '#/today?recap=1' }
}
