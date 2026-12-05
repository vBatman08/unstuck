// No-prep and skipped tasks: how they are named and where they show. Pure: callers pass `now`.
// A no-prep task is a task with `cut: true` and `noPrep: true`; a skipped one has only `cut: true`.
import type { ISODate, ISODateTime, Schedule, Task } from '../../types'
import { dateOf } from '../../engine/time'

/** The status word for a task that is left out of the plan. Undefined for tasks that are planned. */
export function cutStatusWord(t: Task): 'No prep' | 'Not scheduled' | undefined {
  if (!t.cut) return undefined
  return t.noPrep ? 'No prep' : 'Not scheduled'
}

export const isNoPrep = (t: Task): boolean => t.cut === true && t.noPrep === true

const finished = (t: Task) => t.chunks.length > 0 && t.chunks.every((c) => c.done)

/** A no-prep task whose due time has passed: only the finished filter lists it. */
export function isPastNoPrep(t: Task, now: ISODateTime): boolean {
  return isNoPrep(t) && t.due <= now
}

/** What "Put back in the plan" changes: both flags go. */
export const PUT_BACK_PATCH: Partial<Pick<Task, 'cut' | 'noPrep'>> = { cut: undefined, noPrep: undefined }

/** The flags as they were, for Undo. */
export const flagsOf = (t: Task): Partial<Pick<Task, 'cut' | 'noPrep'>> => ({ cut: t.cut, noPrep: t.noPrep })

export interface DueItem {
  task: Task
  noPrep: boolean
}

/**
 * Tasks the "Due:" line shows on `date`: unfinished, planned tasks that are not passed (as in the
 * plan), plus no-prep tasks whose due time is still ahead. Soonest first.
 */
export function dueItemsOn(tasks: readonly Task[], schedule: Schedule, date: ISODate, now: ISODateTime): DueItem[] {
  const out: DueItem[] = []
  for (const t of tasks) {
    if (dateOf(t.due) !== date) continue
    if (isNoPrep(t)) {
      if (!finished(t) && t.due > now) out.push({ task: t, noPrep: true })
      continue
    }
    const st = schedule.tasks[t.id]
    if (!t.cut && st && !st.done && !st.passed) out.push({ task: t, noPrep: false })
  }
  return out.sort((a, b) => (a.task.due < b.task.due ? -1 : a.task.due > b.task.due ? 1 : 0))
}

/** "Quiz 3 (no prep)" or "Quiz 3". */
export const dueTitle = (i: DueItem): string => (i.noPrep ? `${i.task.title} (no prep)` : i.task.title)
