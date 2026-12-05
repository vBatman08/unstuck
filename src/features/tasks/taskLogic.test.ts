import { describe, expect, it } from 'vitest'
import type { Chunk, Course, EarlyDueRule, Schedule, Task } from '../../types'
import {
  cutCandidates,
  describeDays,
  earlyRuleChangeCount,
  groupTasks,
  isTaskDone,
  matchesFilter,
  moveItem,
  resetChangeCount,
  rowState,
  shiftExample,
  taskTotals,
} from './taskLogic'

const chunk = (o: Partial<Chunk> = {}): Chunk => ({ id: 'c', title: 'c', estMin: 30, loggedMin: 0, done: false, ...o })
const task = (o: Partial<Task> = {}): Task => ({
  id: 't',
  title: 'T',
  kind: 'homework',
  due: '2026-12-03T09:00',
  originalDue: '2026-12-03T09:00',
  chunks: [chunk()],
  source: { type: 'manual' },
  createdOn: '2026-12-01',
  ...o,
})
const course = (id: string): Course => ({ id, name: id, color: 0, dailyHomeworkMin: 0, homeworkDays: [] })

describe('taskTotals', () => {
  it('sums estimate, logged and remaining (done chunks have none left)', () => {
    const t = task({ chunks: [chunk({ estMin: 30, loggedMin: 10 }), chunk({ estMin: 20, loggedMin: 20, done: true }), chunk({ estMin: 10, loggedMin: 25 })] })
    expect(taskTotals(t)).toEqual({ estMin: 60, loggedMin: 55, remainingMin: 20 })
  })
})

describe('done and filters', () => {
  it('a task with no chunks is not done', () => {
    expect(isTaskDone(task({ chunks: [] }))).toBe(false)
    expect(isTaskDone(task({ chunks: [chunk({ done: true })] }))).toBe(true)
  })
  it('filters by kind and done', () => {
    expect(matchesFilter(task({ kind: 'test' }), 'test')).toBe(true)
    expect(matchesFilter(task({ kind: 'test' }), 'homework')).toBe(false)
    expect(matchesFilter(task({ chunks: [chunk({ done: true })] }), 'done')).toBe(true)
    expect(matchesFilter(task(), 'all')).toBe(true)
  })
})

describe('groupTasks', () => {
  it('groups by class then no class, sorted by due with cut last', () => {
    const a = task({ id: 'a', courseId: 'x', due: '2026-12-05T09:00' })
    const b = task({ id: 'b', courseId: 'x', due: '2026-12-04T09:00', cut: true })
    const c = task({ id: 'c', courseId: 'x', due: '2026-12-06T09:00' })
    const d = task({ id: 'd', courseId: 'gone' })
    const g = groupTasks([a, b, c, d], [course('x'), course('y')])
    expect(g.map((x) => x.course?.id)).toEqual(['x', undefined])
    expect(g[0].tasks.map((t) => t.id)).toEqual(['a', 'c', 'b'])
    expect(g[1].tasks.map((t) => t.id)).toEqual(['d'])
  })
})

const status = (o: object) => ({ taskId: 't', remainingMin: 30, shortfallMin: 0, lateMin: 0, overdue: false, passed: false, capLifted: false, slackMin: 0, minutesToDue: 100, done: false, ...o })

describe('rowState', () => {
  it('reports cut, done, passed first', () => {
    expect(rowState(task({ cut: true }), undefined).kind).toBe('cut')
    expect(rowState(task({ chunks: [chunk({ done: true })] }), undefined).kind).toBe('done')
    expect(rowState(task(), status({ passed: true })).kind).toBe('passed')
  })
  it('separates late from unplaced time', () => {
    const s = rowState(task(), status({ shortfallMin: 90, lateMin: 30 }))
    expect(s).toMatchObject({ kind: 'active', late: true, noTime: true, unplacedMin: 60 })
    const t = rowState(task(), status({ shortfallMin: 30 }))
    expect(t).toMatchObject({ late: false, noTime: true })
    expect(rowState(task(), status({ overdue: true }))).toMatchObject({ late: true, noTime: false })
  })
})

describe('matchesFilter and no prep', () => {
  const np = task({ cut: true, noPrep: true, due: '2026-12-03T09:00' })
  it('hides a past no-prep task except under the finished filter', () => {
    expect(matchesFilter(np, 'all', '2026-12-03T10:00')).toBe(false)
    expect(matchesFilter(np, 'homework', '2026-12-03T10:00')).toBe(false)
    expect(matchesFilter(np, 'done', '2026-12-03T10:00')).toBe(true)
  })
  it('keeps a no-prep task that is still ahead, and plain cut tasks', () => {
    expect(matchesFilter(np, 'all', '2026-12-03T08:00')).toBe(true)
    expect(matchesFilter(np, 'done', '2026-12-03T08:00')).toBe(false)
    expect(matchesFilter(task({ cut: true }), 'all', '2027-01-01T00:00')).toBe(true)
  })
  it('reports which kind of cut task a row is', () => {
    expect(rowState(np, undefined)).toEqual({ kind: 'cut', noPrep: true })
    expect(rowState(task({ cut: true }), undefined)).toEqual({ kind: 'cut', noPrep: false })
  })
})

describe('cutCandidates', () => {
  it('orders by remaining desc then later deadline first, skipping cut, done and passed', () => {
    const big = task({ id: 'big', chunks: [chunk({ estMin: 120 })] })
    const sameEarly = task({ id: 'e', due: '2026-12-03T09:00', chunks: [chunk({ estMin: 30 })] })
    const sameLate = task({ id: 'l', due: '2026-12-09T09:00', chunks: [chunk({ estMin: 30 })] })
    const cut = task({ id: 'cut', cut: true })
    const passed = task({ id: 'p' })
    const sched = { tasks: { p: status({ passed: true }) } } as unknown as Schedule
    const out = cutCandidates([sameEarly, cut, sameLate, big, passed], sched)
    expect(out.map((c) => c.task.id)).toEqual(['big', 'l', 'e'])
    expect(out[0].remainingMin).toBe(120)
  })
})

describe('bulk helpers', () => {
  it('writes the shift example from the soonest task', () => {
    const t = task({ due: '2026-12-03T09:00' })
    expect(shiftExample([t], 12, 'hours')).toBe('Thu 9:00am becomes Wed 9:00pm')
    expect(shiftExample([t], 1, 'days')).toBe('Thu 9:00am becomes Wed 9:00am')
    expect(shiftExample([t], 0, 'days')).toBe('Thu 9:00am stays the same')
    expect(shiftExample([], 1, 'days')).toBeUndefined()
    expect(shiftExample([t], undefined, 'days')).toBeUndefined()
  })
  it('counts tasks the early rule and reset would change', () => {
    const rule: EarlyDueRule = { enabled: true, cutoff: '09:00', moveTo: '21:00' }
    const ts = [task({ due: '2026-12-03T08:00' }), task({ due: '2026-12-03T09:00' }), task({ due: '2026-12-03T23:00', originalDue: '2026-12-04T09:00' })]
    expect(earlyRuleChangeCount(ts, rule)).toBe(1)
    expect(resetChangeCount(ts)).toBe(2)
  })
})

describe('moveItem and describeDays', () => {
  it('moves within bounds only', () => {
    expect(moveItem([1, 2, 3], 1, -1)).toEqual([2, 1, 3])
    expect(moveItem([1, 2, 3], 2, 1)).toEqual([1, 2, 3])
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3])
  })
  it('describes weekdays', () => {
    expect(describeDays([1, 2, 3, 4, 5])).toBe('school days')
    expect(describeDays([0, 1, 2, 3, 4, 5, 6])).toBe('every day')
    expect(describeDays([0, 3, 1])).toBe('Mon, Wed, Sun')
    expect(describeDays([])).toBe('')
  })
})
