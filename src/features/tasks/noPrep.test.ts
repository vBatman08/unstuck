import { describe, expect, it } from 'vitest'
import type { Schedule, Task } from '../../types'
import { cutStatusWord, dueItemsOn, dueTitle, isPastNoPrep } from './noPrep'

const task = (o: Partial<Task> = {}): Task => ({
  id: 't', title: 'T', kind: 'homework', due: '2026-12-05T09:00', originalDue: '2026-12-05T09:00',
  chunks: [{ id: 'c', title: 'c', estMin: 30, loggedMin: 0, done: false }], source: { type: 'manual' }, createdOn: '2026-12-01', ...o,
})
const st = (o = {}) => ({ taskId: '', remainingMin: 30, shortfallMin: 0, lateMin: 0, overdue: false, passed: false, capLifted: false, slackMin: 0, minutesToDue: 100, done: false, ...o })

describe('cutStatusWord', () => {
  it('names the two kinds of left-out task', () => {
    expect(cutStatusWord(task({ cut: true, noPrep: true }))).toBe('No prep')
    expect(cutStatusWord(task({ cut: true }))).toBe('Not scheduled')
    expect(cutStatusWord(task())).toBeUndefined()
  })
})

describe('isPastNoPrep', () => {
  it('is true only for no-prep tasks whose time has passed', () => {
    const t = task({ cut: true, noPrep: true })
    expect(isPastNoPrep(t, '2026-12-05T09:00')).toBe(true)
    expect(isPastNoPrep(t, '2026-12-05T08:59')).toBe(false)
    expect(isPastNoPrep(task({ cut: true }), '2027-01-01T00:00')).toBe(false)
  })
})

describe('dueItemsOn', () => {
  const tasks = [
    task({ id: 'a', title: 'Essay', due: '2026-12-05T17:00' }),
    task({ id: 'n', title: 'Quiz', due: '2026-12-05T09:00', cut: true, noPrep: true }),
    task({ id: 's', title: 'Skipped', cut: true }),
    task({ id: 'p', title: 'Past', due: '2026-12-05T08:00', cut: true, noPrep: true }),
    task({ id: 'f', title: 'Done', cut: true, noPrep: true, chunks: [{ id: 'c', title: 'c', estMin: 30, loggedMin: 0, done: true }] }),
    task({ id: 'o', title: 'Other day', due: '2026-12-06T09:00', cut: true, noPrep: true }),
  ]
  const sched = { tasks: { a: st(), s: st(), n: st(), p: st(), f: st(), o: st() } } as unknown as Schedule
  it('lists planned and no-prep tasks due that day, soonest first', () => {
    const out = dueItemsOn(tasks, sched, '2026-12-05', '2026-12-05T08:30')
    expect(out.map((i) => dueTitle(i))).toEqual(['Quiz (no prep)', 'Essay'])
  })
  it('drops a no-prep task once its time has passed', () => {
    expect(dueItemsOn(tasks, sched, '2026-12-05', '2026-12-05T09:30').map((i) => i.task.id)).toEqual(['a'])
  })
})
