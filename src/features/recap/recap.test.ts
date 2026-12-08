import { describe, expect, it } from 'vitest'
import { initialState } from '../../engine/initial'
import { computeSchedule } from '../../engine/schedule'
import type { AppState, Task } from '../../types'
import { buildRecap, recapBody, recapReminder } from './recap'

const TODAY = '2026-12-07'
const NOW = '2026-12-07T15:00'

const task = (id: string, est: number, over: Partial<Task> = {}): Task => ({
  id,
  title: `Task ${id}`,
  kind: 'homework',
  due: '2026-12-12T09:00',
  originalDue: '2026-12-12T09:00',
  chunks: [{ id: `${id}-c`, title: `Task ${id}`, estMin: est, loggedMin: 0, done: false }],
  source: { type: 'manual' },
  createdOn: '2026-12-01',
  ...over,
})

function make(over: Partial<AppState> = {}): AppState {
  return {
    ...initialState(),
    tasks: [task('a', 60), task('b', 120)],
    dayBlocks: {
      [TODAY]: [{ id: 'b1', date: TODAY, start: '16:00', minutes: 60 }],
      '2026-12-08': [{ id: 'b2', date: '2026-12-08', start: '16:00', minutes: 120 }],
    },
    ...over,
  }
}

const sched = (s: AppState, now = NOW) => computeSchedule(s, now)

function withDone(s: AppState): AppState {
  const t = s.tasks.map((x) =>
    x.id === 'a' ? { ...x, chunks: [{ ...x.chunks[0], loggedMin: 60, done: true, doneOn: TODAY }] } : x,
  )
  return { ...s, tasks: t, workLog: [{ date: TODAY, minutes: 60, chunkId: 'a-c' }] }
}

describe('buildRecap', () => {
  it('counts what was finished and shows tomorrow', () => {
    const s = withDone(make())
    const r = buildRecap(s, sched(s), TODAY)
    expect(r.done).toMatchObject({ count: 1, minutes: 60, titles: ['Task a'], more: 0 })
    expect(r.next?.date).toBe('2026-12-08')
    expect(r.next?.firstStart).toBe('16:00')
    expect(r.next?.items).toEqual(['Task b'])
  })
  it('keeps at most 5 titles and says how many more', () => {
    const tasks = Array.from({ length: 7 }, (_, i) => task(`t${i}`, 10, { chunks: [{ id: `t${i}-c`, title: 'x', estMin: 10, loggedMin: 10, done: true, doneOn: TODAY }] }))
    const s = make({ tasks, workLog: tasks.map((t) => ({ date: TODAY, minutes: 10, chunkId: t.chunks[0].id })) })
    const r = buildRecap(s, sched(s), TODAY)
    expect(r.done.count).toBe(7)
    expect(r.done.titles).toHaveLength(5)
    expect(r.done.more).toBe(2)
  })
  it('lists what was pushed today', () => {
    const s = make({ pushLog: [{ date: TODAY, minutes: 30, chunkId: 'b-c', reason: 'manual' }] })
    const r = buildRecap(s, sched(s), TODAY)
    expect(r.pushed).toEqual({ minutes: 30, titles: ['Task b'] })
  })
  it('skips days with no work to find the next one', () => {
    const s = make({ dayBlocks: { [TODAY]: [], '2026-12-08': [], '2026-12-09': [{ id: 'x', date: '2026-12-09', start: '17:00', minutes: 60 }] } })
    expect(buildRecap(s, sched(s), TODAY).next?.date).toBe('2026-12-09')
  })
  it('has no next day when nothing is planned', () => {
    const s = make({ tasks: [], dayBlocks: {} })
    expect(buildRecap(s, sched(s), TODAY).next).toBeUndefined()
  })
})

describe('recapBody', () => {
  it('reads plainly with and without done work', () => {
    const s = withDone(make())
    expect(recapBody(buildRecap(s, sched(s), TODAY))).toBe('1 done, 1h. Tomorrow: 2h planned, first at 4:00pm.')
    const n = make()
    expect(recapBody(buildRecap(n, sched(n), TODAY))).toBe('Nothing checked off today. Tomorrow: 2h planned, first at 4:00pm.')
  })
})

describe('recapReminder', () => {
  it('is set for 8:30pm today by default', () => {
    const s = make()
    expect(recapReminder(s, sched(s), NOW)).toEqual({
      at: '2026-12-07T20:30',
      kind: 'recap',
      title: "Today's recap",
      body: 'Nothing checked off today. Tomorrow: 2h planned, first at 4:00pm.',
      tag: 'recap:2026-12-07',
      url: '#/today?recap=1',
    })
  })
  it('uses the chosen time', () => {
    const s = make({ settings: { ...initialState().settings, recapTime: '19:15' } })
    expect(recapReminder(s, sched(s), NOW)?.at).toBe('2026-12-07T19:15')
  })
  it('is null when turned off, ended, past, or nothing happened', () => {
    const off = make({ settings: { ...initialState().settings, reminders: { blockStart: true, fallingBehind: true, recap: false } } })
    expect(recapReminder(off, sched(off), NOW)).toBeNull()
    const ended = make({ endedDay: TODAY })
    expect(recapReminder(ended, sched(ended), NOW)).toBeNull()
    const s = make()
    expect(recapReminder(s, sched(s, '2026-12-07T21:00'), '2026-12-07T21:00')).toBeNull()
    const empty = make({ tasks: [], dayBlocks: {} })
    expect(recapReminder(empty, sched(empty), NOW)).toBeNull()
  })
  it('still reminds when work was done and nothing is left', () => {
    const s = withDone(make({ tasks: [task('a', 60)], dayBlocks: {} }))
    const r = recapReminder(s, sched(s), NOW)
    expect(r?.body).toBe('1 done, 1h.')
  })
})

describe('moved to later', () => {
  it('passes the moved minutes through, never negative', () => {
    const s = make()
    expect(buildRecap(s, sched(s), TODAY).moved).toBe(0)
    expect(buildRecap(s, sched(s), TODAY, 200).moved).toBe(200)
    expect(buildRecap(s, sched(s), TODAY, -5).moved).toBe(0)
  })
})
