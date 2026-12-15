import { describe, expect, it } from 'vitest'
import type { AppState, Schedule, Task } from '../../types'
import { initialState } from '../../engine/initial'
import { daysToShow, deadlineGroups, doneToday, fmtTimer, pushedTone, slackTone, studyTotals, timerMinutes } from './logic'

const task = (id: string, due: string, over: Partial<Task> = {}): Task => ({
  id,
  title: id,
  kind: 'homework',
  due,
  originalDue: due,
  chunks: [{ id: `${id}-c`, title: 'Part', estMin: 60, loggedMin: 20, done: false }],
  source: { type: 'manual' },
  createdOn: '2026-12-01',
  ...over,
})

const withTasks = (tasks: Task[]): AppState => ({ ...initialState(), tasks })

describe('today logic', () => {
  it('totals study minutes, skipping cut and passed tasks', () => {
    const s = withTasks([
      task('a', '2026-12-05T09:00'),
      task('b', '2026-12-05T09:00', { cut: true }),
      task('c', '2026-12-05T09:00'),
      task('d', '2026-12-05T09:00', { chunks: [{ id: 'd1', title: 'x', estMin: 90, loggedMin: 30, done: true, doneOn: '2026-12-02' }] }),
    ])
    expect(studyTotals(s, new Set(['c']))).toEqual({ loggedMin: 50, totalMin: 90 })
  })

  it('flags slack and pushed only when they are a problem', () => {
    expect(slackTone(300, true)).toBe('none')
    expect(slackTone(119, true)).toBe('warn')
    expect(slackTone(0, true)).toBe('critical')
    expect(slackTone(0, false)).toBe('none')
    expect(pushedTone(44)).toBe('none')
    expect(pushedTone(45)).toBe('warn')
    expect(pushedTone(150)).toBe('critical')
  })

  it('groups deadlines by due date, titled by the earliest task, soonest first', () => {
    const s = withTasks([
      task('late', '2026-12-20T09:00'),
      task('x', '2026-12-04T17:00'),
      task('y', '2026-12-04T09:00'),
      task('g1', '2026-12-10T09:00', { source: { type: 'template', groupId: 'G' } }),
      task('g2', '2026-12-12T09:00', { source: { type: 'template', groupId: 'G' } }),
    ])
    const mins = { late: 28000, x: 3500, y: 3000, g1: 10000, g2: 12000 }
    const schedule = {
      tasks: Object.fromEntries(Object.entries(mins).map(([id, m]) => [id, { minutesToDue: m, passed: false }])),
    } as unknown as Schedule
    const g = deadlineGroups(s, schedule)
    expect(g.map((x) => x.label)).toEqual(['y +1', 'g1', 'g2', 'late'])
    expect(g[0].soon).toBe(true)
    expect(g[0].due).toBe('2026-12-04T09:00')
    expect(g[0].minutesToDue).toBe(3000)
    expect(g[1].soon).toBe(false)
    expect(g[1].due).toBe('2026-12-10T09:00')
  })

  it('lists today done work per chunk and homework, and early homework', () => {
    const s: AppState = {
      ...withTasks([task('a', '2026-12-05T09:00')]),
      courses: [{ id: 'c1', name: 'Econ', color: 2, dailyHomeworkMin: 30, homeworkDays: [1] }],
      workLog: [
        { date: '2026-12-02', minutes: 10, chunkId: 'a-c' },
        { date: '2026-12-02', minutes: 15, chunkId: 'a-c' },
        { date: '2026-12-02', minutes: 30, homeworkCourseId: 'c1' },
        { date: '2026-12-01', minutes: 99, chunkId: 'a-c' },
      ],
      homeworkDone: [
        { date: '2026-12-02', courseId: 'c1', loggedMin: 30 },
        { date: '2026-12-03', courseId: 'c1', loggedMin: 0 },
      ],
    }
    const items = doneToday(s, '2026-12-02')
    expect(items).toHaveLength(3)
    expect(items[0]).toMatchObject({ kind: 'chunk', minutes: 25, chunkDone: false })
    expect(items[1]).toMatchObject({ kind: 'homework', minutes: 30, date: '2026-12-02' })
    expect(items[2]).toMatchObject({ kind: 'homework', date: '2026-12-03', nothingAssigned: true })
  })

  it('does not list partly logged homework as done', () => {
    const s: AppState = {
      ...initialState(),
      courses: [{ id: 'c1', name: 'Econ', color: 2, dailyHomeworkMin: 30, homeworkDays: [1] }],
      workLog: [{ date: '2026-12-02', minutes: 10, homeworkCourseId: 'c1' }],
    }
    expect(doneToday(s, '2026-12-02')).toEqual([])
    const done = { ...s, homeworkDone: [{ date: '2026-12-02', courseId: 'c1', loggedMin: 10 }] }
    expect(doneToday(done, '2026-12-02')).toHaveLength(1)
  })

  it('shows homework checked off early with its logged minutes', () => {
    const s: AppState = {
      ...initialState(),
      courses: [{ id: 'c1', name: 'Econ', color: 2, dailyHomeworkMin: 30, homeworkDays: [1] }],
      homeworkDone: [{ date: '2026-12-04', courseId: 'c1', loggedMin: 30 }],
    }
    const items = doneToday(s, '2026-12-02')
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ kind: 'homework', date: '2026-12-04', minutes: 30, nothingAssigned: false })
  })

  it('includes a task finished without logging', () => {
    const t = task('f', '2026-12-05T09:00', { chunks: [{ id: 'f1', title: 'f', estMin: 30, loggedMin: 0, done: true, doneOn: '2026-12-02' }] })
    const items = doneToday(withTasks([t]), '2026-12-02')
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ minutes: 0, chunkDone: true, taskFinished: true })
  })

  it('formats timers', () => {
    expect(fmtTimer(0)).toBe('0:00')
    expect(fmtTimer(905)).toBe('15:05')
    expect(fmtTimer(3725)).toBe('1:02:05')
    expect(timerMinutes(0)).toBe(0)
    expect(timerMinutes(20)).toBe(1)
    expect(timerMinutes(14 * 60 + 40)).toBe(15)
  })
})

import { focusButtons, studyDoneParts } from './logic'

describe('stats and focus buttons', () => {
  it('splits study done so the value stays short', () => {
    expect(studyDoneParts(0, 43 * 60 + 56)).toEqual({ value: '0m', of: 'of 43h 56m' })
  })
  it('puts Log time first in the minutes mode', () => {
    const b = focusButtons(true, false)
    expect(b.primary).toEqual({ kind: 'logMore', label: 'Log time, more to do' })
    expect(b.secondary).toEqual({ kind: 'done', label: 'Done, this piece is finished' })
  })
  it('keeps Done first outside the minutes mode and for homework', () => {
    expect(focusButtons(false, false).primary).toEqual({ kind: 'done', label: 'Done' })
    expect(focusButtons(false, false).secondary?.kind).toBe('logMore')
    expect(focusButtons(true, true)).toEqual({ primary: { kind: 'done', label: 'Done' } })
  })
})

describe('daysToShow', () => {
  const days = Array.from({ length: 40 }, (_, i) => i)
  it('shows the first 3, 7 or 30 days', () => {
    expect(daysToShow(days, 3)).toEqual([0, 1, 2])
    expect(daysToShow(days, 7)).toHaveLength(7)
    expect(daysToShow(days, 30)).toHaveLength(30)
  })
  it('shows what there is when there are fewer', () => {
    expect(daysToShow([1, 2], 7)).toEqual([1, 2])
    expect(daysToShow([], 3)).toEqual([])
  })
})
