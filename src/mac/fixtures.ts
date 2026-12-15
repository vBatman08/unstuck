// Test fixtures for the Mac planning code. Only tests import this file.
import { initialState } from '../engine/initial'
import type { AppState, Task } from '../types'

export const TODAY = '2026-12-14'
export const NOW = '2026-12-14T15:00'

/** Monday 2026-12-14: two classes with daily homework, one project with two chunks, 3h of study time. */
export function fixture(over: Partial<AppState> = {}): AppState {
  const task: Task = {
    id: 't1',
    title: 'Econ essay',
    courseId: 'c1',
    kind: 'project',
    due: '2026-12-19T09:00',
    originalDue: '2026-12-19T09:00',
    chunks: [
      { id: 'k1', title: 'Outline', estMin: 60, loggedMin: 0, done: false },
      { id: 'k2', title: 'Draft', estMin: 90, loggedMin: 0, done: false },
    ],
    source: { type: 'manual' },
    createdOn: '2026-12-01',
  }
  return {
    ...initialState(),
    courses: [
      { id: 'c1', name: 'Econ', color: 3, dailyHomeworkMin: 30, homeworkDays: [0, 1, 2, 3, 4, 5, 6] },
      { id: 'c2', name: 'Calc', color: 9, dailyHomeworkMin: 20, homeworkDays: [0, 1, 2, 3, 4, 5, 6] },
    ],
    tasks: [task],
    dayBlocks: { [TODAY]: [{ id: 'b1', date: TODAY, start: '16:00', minutes: 180 }] },
    lastRolloverDate: TODAY,
    ...over,
  }
}

/** The same, with `n` tasks and `logs` work log entries, for timing. */
export function bigFixture(n: number, logs: number): AppState {
  const s = fixture()
  const tasks: Task[] = []
  const workLog: AppState['workLog'] = []
  for (let i = 0; i < n; i++) {
    const day = 15 + (i % 14)
    tasks.push({
      id: `T${i}`,
      title: `Task ${i}`,
      courseId: i % 2 ? 'c1' : 'c2',
      kind: i % 3 === 0 ? 'project' : 'homework',
      due: `2026-12-${String(day).padStart(2, '0')}T09:00`,
      originalDue: `2026-12-${String(day).padStart(2, '0')}T09:00`,
      chunks: [
        { id: `K${i}a`, title: 'Part one', estMin: 45, loggedMin: 0, done: false },
        { id: `K${i}b`, title: 'Part two', estMin: 30, loggedMin: 0, done: false },
      ],
      source: { type: 'manual' },
      createdOn: '2026-11-20',
    })
  }
  for (let i = 0; i < logs; i++) {
    const t = i % n
    const date = `2026-12-${String(1 + (i % 13)).padStart(2, '0')}`
    workLog.push({ date, minutes: 1, chunkId: `K${t}${i % 2 ? 'a' : 'b'}` })
  }
  const sums = new Map<string, number>()
  for (const w of workLog) sums.set(w.chunkId ?? '', (sums.get(w.chunkId ?? '') ?? 0) + w.minutes)
  for (const t of tasks) for (const c of t.chunks) c.loggedMin = sums.get(c.id) ?? 0
  const dayBlocks: AppState['dayBlocks'] = {}
  for (let d = 14; d <= 31; d++) {
    const date = `2026-12-${d}`
    dayBlocks[date] = [{ id: `b${d}`, date, start: '16:00', minutes: 240 }]
  }
  return { ...s, tasks, workLog, dayBlocks }
}
