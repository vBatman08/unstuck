// Pure helpers for the Plan screen.
import { dateOf } from '../../engine/time'
import type { AppState, DayHistory, DayPlan, ISODate, Schedule, Task } from '../../types'

/** Unfinished, un-cut tasks whose deadline has not been dropped, soonest first. */
export function openTasks(state: AppState, schedule: Schedule): Task[] {
  return state.tasks
    .filter((t) => {
      const st = schedule.tasks[t.id]
      return !t.cut && !!st && !st.done && !st.passed
    })
    .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0))
}

/** The soonest deadline that has not passed yet. */
export function nextDeadline(state: AppState, schedule: Schedule): { task: Task; minutesToDue: number } | undefined {
  for (const t of openTasks(state, schedule)) {
    const m = schedule.tasks[t.id].minutesToDue
    if (m > 0) return { task: t, minutesToDue: m }
  }
  return undefined
}

export function deadlinesOn(tasks: Task[], date: ISODate): Task[] {
  return tasks.filter((t) => dateOf(t.due) === date)
}

/** Minutes the day can hold: planned plus still free. */
export const capacityOf = (d: DayPlan): number => d.plannedMin + d.freeMin

export const isWeekend = (weekday: number): boolean => weekday === 0 || weekday === 6

/** 'Econ 101: Essay outline', 'Homework: Econ 101', or 'Something you removed'. */
export function pushedLabel(state: AppState, item: DayHistory['pushed'][number]): string {
  if (item.homeworkCourseId !== undefined) {
    const c = state.courses.find((x) => x.id === item.homeworkCourseId)
    return `Homework: ${c?.name ?? 'a deleted class'}`
  }
  const task = state.tasks.find((t) => t.id === item.taskId || t.chunks.some((ch) => ch.id === item.chunkId))
  if (!task) return 'A task you removed'
  const course = state.courses.find((c) => c.id === task.courseId)
  return course ? `${course.name}: ${task.title}` : task.title
}
