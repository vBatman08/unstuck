// Pure helpers for the Tasks area. No React, no clock: callers pass `today` / `now`.
import { applyEarlyDueRule, shiftDue } from '../../engine/bulk'
import { addDays, at, fmtDue } from '../../engine/time'
import { isPastNoPrep } from './noPrep'
import type { Chunk, Course, EarlyDueRule, ISODate, ISODateTime, Schedule, Task, TaskKind, TaskStatus } from '../../types'

export type TaskFilter = 'all' | 'homework' | 'project' | 'test' | 'done'

export const FILTER_OPTIONS: { value: TaskFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'homework', label: 'Homework' },
  { value: 'project', label: 'Projects' },
  { value: 'test', label: 'Tests' },
  { value: 'done', label: 'Done' },
]

export const KIND_LABEL: Record<TaskKind, string> = { homework: 'Homework', project: 'Project', test: 'Test' }

export function chunkRemaining(c: Chunk): number {
  return c.done ? 0 : Math.max(0, c.estMin - c.loggedMin)
}

export function taskTotals(t: Task): { estMin: number; loggedMin: number; remainingMin: number } {
  let estMin = 0
  let loggedMin = 0
  let remainingMin = 0
  for (const c of t.chunks) {
    estMin += c.estMin
    loggedMin += c.loggedMin
    remainingMin += chunkRemaining(c)
  }
  return { estMin, loggedMin, remainingMin }
}

export function isTaskDone(t: Task): boolean {
  return t.chunks.length > 0 && t.chunks.every((c) => c.done)
}

/** `now` hides a no-prep task whose time has passed, except under the finished filter. */
export function matchesFilter(t: Task, f: TaskFilter, now?: ISODateTime): boolean {
  const past = now !== undefined && isPastNoPrep(t, now)
  if (f === 'done') return isTaskDone(t) || past
  if (past) return false
  if (f === 'all') return true
  return t.kind === f
}

/** Active and finished tasks by due date, cut tasks last. */
export function sortTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    const ca = a.cut ? 1 : 0
    const cb = b.cut ? 1 : 0
    if (ca !== cb) return ca - cb
    if (a.due !== b.due) return a.due < b.due ? -1 : 1
    return a.title.localeCompare(b.title)
  })
}

export interface TaskGroup {
  course?: Course
  tasks: Task[]
}

/** One group per class (in class order), then "No class". Empty groups are left out. */
export function groupTasks(tasks: Task[], courses: Course[]): TaskGroup[] {
  const groups: TaskGroup[] = []
  for (const course of courses) {
    const list = tasks.filter((t) => t.courseId === course.id)
    if (list.length) groups.push({ course, tasks: sortTasks(list) })
  }
  const known = new Set(courses.map((c) => c.id))
  const rest = tasks.filter((t) => !t.courseId || !known.has(t.courseId))
  if (rest.length) groups.push({ tasks: sortTasks(rest) })
  return groups
}

export type RowState =
  | { kind: 'cut'; noPrep: boolean }
  | { kind: 'done' }
  | { kind: 'passed' }
  | { kind: 'active'; late: boolean; lateMin: number; overdue: boolean; noTime: boolean; unplacedMin: number; finishDate?: ISODate }

export function rowState(t: Task, s: TaskStatus | undefined): RowState {
  if (t.cut) return { kind: 'cut', noPrep: t.noPrep === true }
  if (isTaskDone(t)) return { kind: 'done' }
  if (s?.passed) return { kind: 'passed' }
  const lateMin = s?.lateMin ?? 0
  const overdue = s?.overdue ?? false
  const unplacedMin = Math.max(0, (s?.shortfallMin ?? 0) - lateMin)
  return {
    kind: 'active',
    late: lateMin > 0 || overdue,
    lateMin,
    overdue,
    noTime: unplacedMin > 0,
    unplacedMin,
    finishDate: s?.finishDate,
  }
}

export interface CutCandidate {
  task: Task
  remainingMin: number
}

/** Unfinished, un-cut, not-passed tasks. Biggest remaining time first, then the later deadline first. */
export function cutCandidates(tasks: Task[], schedule: Schedule): CutCandidate[] {
  const out: CutCandidate[] = []
  for (const task of tasks) {
    if (task.cut || isTaskDone(task)) continue
    if (schedule.tasks[task.id]?.passed) continue
    out.push({ task, remainingMin: taskTotals(task).remainingMin })
  }
  return out.sort((a, b) => {
    if (a.remainingMin !== b.remainingMin) return b.remainingMin - a.remainingMin
    if (a.task.due !== b.task.due) return a.task.due < b.task.due ? 1 : -1
    return a.task.title.localeCompare(b.task.title)
  })
}

// ---------- bulk due dates ----------

export type DueSnapshot = { id: string; due: ISODateTime }[]

export function snapshotDues(tasks: Task[]): DueSnapshot {
  return tasks.map((t) => ({ id: t.id, due: t.due }))
}

/** 'Thu 9:00am becomes Wed 9:00pm' for the first (soonest) task. */
export function shiftExample(tasks: Task[], amount: number | undefined, unit: 'hours' | 'days'): string | undefined {
  if (!tasks.length || amount === undefined || !Number.isFinite(amount)) return undefined
  const first = [...tasks].sort((a, b) => (a.due < b.due ? -1 : 1))[0]
  const next = shiftDue(first.due, amount, unit)
  return next === first.due ? `${fmtDue(first.due)} stays the same` : `${fmtDue(first.due)} becomes ${fmtDue(next)}`
}

export function earlyRuleChangeCount(tasks: Task[], rule: EarlyDueRule): number {
  return tasks.filter((t) => applyEarlyDueRule(t.due, rule) !== t.due).length
}

export function resetChangeCount(tasks: Task[]): number {
  return tasks.filter((t) => t.due !== t.originalDue).length
}

// ---------- lists ----------

/** Move item at `index` by `dir` (-1 up, 1 down). Returns the same array when it cannot move. */
export function moveItem<T>(list: T[], index: number, dir: -1 | 1): T[] {
  const to = index + dir
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list
  const out = [...list]
  ;[out[index], out[to]] = [out[to], out[index]]
  return out
}

/** Sensible default for "finish by": tomorrow, 5:00pm. */
export function defaultDue(today: ISODate): ISODateTime {
  return at(addDays(today, 1), '17:00')
}

// ---------- classes ----------

const SCHOOL_DAYS = [1, 2, 3, 4, 5]
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function describeDays(days: number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b)
  if (sorted.length === 7) return 'every day'
  if (sorted.length === 5 && SCHOOL_DAYS.every((d) => sorted.includes(d))) return 'school days'
  // Monday first in the list.
  const ordered = [...sorted.filter((d) => d !== 0), ...sorted.filter((d) => d === 0)]
  return ordered.map((d) => DAY_NAMES[d]).join(', ')
}
