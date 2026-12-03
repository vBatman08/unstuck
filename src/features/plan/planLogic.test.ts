import { describe, expect, it } from 'vitest'
import type { AppState, Schedule, Task } from '../../types'
import { capacityOf, deadlinesOn, nextDeadline, openTasks, pushedLabel } from './planLogic'

const task = (id: string, due: string, extra: Partial<Task> = {}): Task => ({
  id, title: id, kind: 'homework', due, originalDue: due, chunks: [{ id: id + 'c', title: 'x', estMin: 30, loggedMin: 0, done: false }],
  source: { type: 'manual' }, createdOn: '2026-12-01', ...extra,
})
const st = (minutesToDue: number, extra = {}) => ({ taskId: '', remainingMin: 30, shortfallMin: 0, lateMin: 0, overdue: false, passed: false, capLifted: false, slackMin: 0, minutesToDue, done: false, ...extra })

const state = { tasks: [task('b', '2026-12-05T09:00'), task('a', '2026-12-03T09:00'), task('o', '2026-12-01T09:00'), task('c', '2026-12-04T09:00', { cut: true })], courses: [{ id: 'k', name: 'Econ', color: 0, dailyHomeworkMin: 30, homeworkDays: [] }] } as unknown as AppState
const sched = { tasks: { a: st(100), b: st(500), o: st(-50), c: st(300) } } as unknown as Schedule

describe('planLogic', () => {
  it('orders open tasks and finds the next upcoming deadline', () => {
    expect(openTasks(state, sched).map((t) => t.id)).toEqual(['o', 'a', 'b'])
    expect(nextDeadline(state, sched)?.task.id).toBe('a')
    expect(deadlinesOn(openTasks(state, sched), '2026-12-05').map((t) => t.id)).toEqual(['b'])
  })
  it('capacity is planned plus free', () => {
    expect(capacityOf({ plannedMin: 90, freeMin: 150 } as never)).toBe(240)
  })
  it('labels pushed items', () => {
    expect(pushedLabel(state, { homeworkCourseId: 'k', minutes: 30 })).toBe('Homework: Econ')
    expect(pushedLabel(state, { taskId: 'a', chunkId: 'ac', minutes: 30 })).toBe('a')
  })
})
