// Pure logic for the Today screen. No React, no clock reads.
import type { AppState, ISODate, ISODateTime, Schedule } from '../../types'
import { dateOf, fmtMin } from '../../engine/time'

export type Tone = 'none' | 'warn' | 'critical'

/** Study done: minutes logged against all planned work, and the total of that work. */
export function studyTotals(state: AppState, passedTaskIds: ReadonlySet<string>): { loggedMin: number; totalMin: number } {
  let loggedMin = 0
  let totalMin = 0
  for (const t of state.tasks) {
    if (t.cut || passedTaskIds.has(t.id)) continue
    for (const c of t.chunks) {
      loggedMin += c.loggedMin
      totalMin += c.done ? c.loggedMin : Math.max(c.estMin, c.loggedMin)
    }
  }
  return { loggedMin, totalMin }
}

/** Slack under 2h is a problem; none at all is serious. Nothing left to do is never a problem. */
export function slackTone(freeMin: number, hasWork: boolean): Tone {
  if (!hasWork) return 'none'
  if (freeMin <= 0) return 'critical'
  return freeMin < 120 ? 'warn' : 'none'
}

/** Same thresholds the coach uses: 45m warns, 150m is serious. */
export function pushedTone(pushedMin: number): Tone {
  if (pushedMin >= 150) return 'critical'
  return pushedMin >= 45 ? 'warn' : 'none'
}

export interface DeadlineGroup {
  key: string
  label: string
  due: ISODateTime
  minutesToDue: number
  taskIds: string[]
  /** Due within 3 days, or already past. */
  soon: boolean
}

const SOON_MIN = 3 * 24 * 60

/** One group per due date, for unfinished, uncut, unpassed tasks. */
export function deadlineGroups(state: AppState, schedule: Schedule): DeadlineGroup[] {
  const map = new Map<string, DeadlineGroup>()
  const firstTitle = new Map<string, string>()
  for (const t of state.tasks) {
    const st = schedule.tasks[t.id]
    if (t.cut || t.chunks.every((c) => c.done) || st?.passed) continue
    const key = dateOf(t.due)
    const mins = st?.minutesToDue ?? 0
    const g = map.get(key)
    if (!g) {
      map.set(key, { key, label: t.title, due: t.due, minutesToDue: mins, taskIds: [t.id], soon: mins <= SOON_MIN })
      firstTitle.set(key, t.title)
    } else {
      g.taskIds.push(t.id)
      if (t.due < g.due) {
        g.due = t.due
        firstTitle.set(key, t.title)
        g.minutesToDue = mins
        g.soon = mins <= SOON_MIN
      }
    }
  }
  const out = [...map.values()]
  for (const g of out) {
    g.label = firstTitle.get(g.key) ?? g.label
    if (g.taskIds.length > 1) g.label = `${g.label} +${g.taskIds.length - 1}`
  }
  return out.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.key < b.key ? -1 : 1))
}

export interface DoneItem {
  key: string
  kind: 'chunk' | 'homework'
  /** Date the work is recorded on (later than today for homework checked off early). */
  date: ISODate
  minutes: number
  chunkId?: string
  courseId?: string
  title: string
  chunkTitle?: string
  courseName?: string
  courseColor?: number
  /** The chunk was checked off (not just logged). */
  chunkDone: boolean
  /** Every chunk of the task is done and this one was finished today. */
  taskFinished: boolean
  nothingAssigned: boolean
}

/** Work recorded today, grouped per chunk / homework. Includes tasks finished without logging and early homework. */
export function doneToday(state: AppState, today: ISODate): DoneItem[] {
  const items = new Map<string, DoneItem>()
  const chunkItem = (chunkId: string): DoneItem | undefined => {
    const existing = items.get(`c:${chunkId}`)
    if (existing) return existing
    for (const t of state.tasks) {
      const c = t.chunks.find((x) => x.id === chunkId)
      if (!c) continue
      const course = state.courses.find((x) => x.id === t.courseId)
      const chunkDone = c.done && c.doneOn === today
      const item: DoneItem = {
        key: `c:${chunkId}`,
        kind: 'chunk',
        date: today,
        minutes: 0,
        chunkId,
        courseId: course?.id,
        title: t.title,
        chunkTitle: c.title !== t.title ? c.title : undefined,
        courseName: course?.name,
        courseColor: course?.color,
        chunkDone,
        taskFinished: chunkDone && t.chunks.every((x) => x.done),
        nothingAssigned: false,
      }
      items.set(item.key, item)
      return item
    }
    return undefined
  }
  const homeworkItem = (courseId: string, date: ISODate, minutes: number): void => {
    const course = state.courses.find((c) => c.id === courseId)
    if (!course) return
    const key = `h:${courseId}:${date}`
    const prev = items.get(key)
    if (prev) {
      prev.minutes += minutes
      return
    }
    items.set(key, {
      key,
      kind: 'homework',
      date,
      minutes,
      courseId,
      title: 'Homework',
      courseName: course.name,
      courseColor: course.color,
      chunkDone: true,
      taskFinished: false,
      nothingAssigned: false,
    })
  }

  // Partly logged homework (minutes logged, not checked off) is still to do, so it is not "done".
  const checkedOff = new Set(state.homeworkDone.map((h) => `${h.courseId}|${h.date}`))
  for (const w of state.workLog) {
    if (w.date !== today) continue
    if (w.chunkId !== undefined) {
      const it = chunkItem(w.chunkId)
      if (it) it.minutes += w.minutes
    } else if (w.homeworkCourseId !== undefined && checkedOff.has(`${w.homeworkCourseId}|${w.date}`)) {
      homeworkItem(w.homeworkCourseId, w.date, w.minutes)
    }
  }
  for (const t of state.tasks) {
    for (const c of t.chunks) if (c.done && c.doneOn === today) chunkItem(c.id)
  }
  for (const h of state.homeworkDone) {
    if (h.date < today) continue
    if (h.date === today && h.loggedMin > 0) continue
    homeworkItem(h.courseId, h.date, h.date > today ? h.loggedMin : 0)
    const it = items.get(`h:${h.courseId}:${h.date}`)
    if (it) it.nothingAssigned = h.loggedMin === 0
  }
  return [...items.values()]
}

/** "m:ss" or "h:mm:ss". */
export function fmtTimer(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`
}

/** Minutes to pre-fill from a timer: 0 before it starts, otherwise rounded, at least 1. */
export function timerMinutes(elapsedSec: number): number {
  return elapsedSec <= 0 ? 0 : Math.max(1, Math.round(elapsedSec / 60))
}

/** Study tile text: the value never wraps; "of 43h 56m" is a smaller second line. */
export function studyDoneParts(loggedMin: number, totalMin: number): { value: string; of: string } {
  return { value: fmtMin(loggedMin), of: `of ${fmtMin(totalMin)}` }
}

export interface FocusButtons {
  /** The large button. */
  primary: { kind: 'done' | 'logMore'; label: string }
  /** The button under it, if any. */
  secondary?: { kind: 'done' | 'logMore'; label: string }
}

/** Buttons for the focus sheet. In the short "just N minutes" mode, logging time comes first
 * because the person usually has not finished the whole piece. */
export function focusButtons(mini: boolean, homework: boolean): FocusButtons {
  if (homework) return { primary: { kind: 'done', label: 'Done' } }
  if (mini) {
    return {
      primary: { kind: 'logMore', label: 'Log time, more to do' },
      secondary: { kind: 'done', label: 'Done, this piece is finished' },
    }
  }
  return { primary: { kind: 'done', label: 'Done' }, secondary: { kind: 'logMore', label: 'Log time, more to do' } }
}

/** The first `range` days of an already-sorted list of days after today (fewer if there are fewer). */
export function daysToShow<T>(days: readonly T[], range: number): T[] {
  return days.slice(0, Math.max(0, range))
}
