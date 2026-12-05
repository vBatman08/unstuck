import { describe, expect, it } from 'vitest'
import type { Chunk, ImportCandidate, Task } from '../../types'
import { type InboxItem, taskFromItem, triage } from './triage'

const cand = (uid: string, extra: Partial<ImportCandidate> = {}): ImportCandidate => ({
  uid, title: uid, due: '2030-01-02T23:59', originalDue: '2030-01-02T23:59', kind: 'homework', estMin: 30, include: true, ...extra,
})
const existing = (id: string, uid: string, originalDue = '2030-01-02T23:59') => ({ id, originalDue, source: { type: 'canvas', uid } }) as unknown as Task
const none = new Set<string>()

describe('triage', () => {
  it('fresh: new, included', () => {
    expect(triage([cand('a')], { tasks: [], ignoredUids: [] }, none).fresh.map((c) => c.uid)).toEqual(['a'])
  })
  it('past: new but not included and not ignored', () => {
    const r = triage([cand('a', { include: false }), cand('b', { include: false })], { tasks: [], ignoredUids: ['b'] }, none)
    expect(r.past.map((c) => c.uid)).toEqual(['a'])
    expect(r.fresh).toEqual([])
  })
  it('ignored and waiting are left out of everything', () => {
    const r = triage([cand('a'), cand('b'), cand('c', { include: false })], { tasks: [], ignoredUids: ['a'] }, new Set(['b', 'c']))
    expect(r).toEqual({ fresh: [], changed: [], past: [] })
  })
  it('changed: a task whose original due differs; same date is nothing', () => {
    const tasks = [existing('t1', 'a'), existing('t2', 'b')]
    const r = triage(
      [cand('a', { originalDue: '2030-01-09T23:59', existingTaskId: 't1' }), cand('b', { existingTaskId: 't2' })],
      { tasks, ignoredUids: [] },
      none,
    )
    expect(r.changed.map((c) => c.uid)).toEqual(['a'])
    expect(r.fresh).toEqual([])
  })
  it('finds an existing task by uid when existingTaskId is missing, and ignores past existing ones', () => {
    const r = triage([cand('a', { originalDue: '2030-01-09T23:59' }), cand('b', { include: false, originalDue: '2020-01-01T00:00' })], { tasks: [existing('t1', 'a'), existing('t2', 'b')], ignoredUids: [] }, none)
    expect(r.changed.map((c) => c.uid)).toEqual(['a'])
    expect(r.past).toEqual([])
  })
})

let n = 0
const opts = {
  today: '2030-01-01',
  makeId: () => `id${++n}`,
  makeChunks: (title: string, _k: string, estMin: number): Chunk[] => [{ id: `k${++n}`, title, estMin, loggedMin: 0, done: false }, { id: `k${++n}`, title, estMin: 1, loggedMin: 0, done: false }],
  maxPerDay: (k: string) => (k === 'project' ? 90 : 60),
}
const item: InboxItem = { uid: 'u1', title: 'Quiz 1', courseName: 'Chem', due: '2030-01-02T23:59', originalDue: '2030-01-02T23:59', kind: 'test', estMin: 240, courseId: 'c1' }

describe('taskFromItem', () => {
  it('add uses the chosen minutes', () => {
    const t = taskFromItem(item, { action: 'add', minutes: 45 }, opts)
    expect(t).toMatchObject({ title: 'Quiz 1', courseId: 'c1', kind: 'test', source: { type: 'canvas', uid: 'u1' }, maxPerDayMin: 60, createdOn: '2030-01-01', due: item.due, originalDue: item.originalDue })
    expect(t.chunks[0].estMin).toBe(45)
    expect(t.chunks.every((c) => !c.done)).toBe(true)
    expect('cut' in t || 'noPrep' in t).toBe(false)
  })
  it('omits courseId when empty or undefined', () => {
    expect('courseId' in taskFromItem({ ...item, courseId: '' }, { action: 'skip' }, opts)).toBe(false)
    expect('courseId' in taskFromItem({ ...item, courseId: undefined }, { action: 'skip' }, opts)).toBe(false)
  })
  it('done: every piece done, nothing logged, no doneOn', () => {
    const t = taskFromItem(item, { action: 'done' }, opts)
    expect(t.chunks[0].estMin).toBe(240)
    expect(t.chunks.every((c) => c.done && c.loggedMin === 0 && !('doneOn' in c))).toBe(true)
    expect(t.cut).toBeUndefined()
  })
  it('skip: cut, pieces for the default estimate', () => {
    const t = taskFromItem(item, { action: 'skip' }, opts)
    expect(t.cut).toBe(true)
    expect('noPrep' in t).toBe(false)
    expect(t.chunks[0].estMin).toBe(240)
  })
  it('noPrep: cut and noPrep, pieces for the default estimate', () => {
    const t = taskFromItem({ ...item, kind: 'project' }, { action: 'noPrep' }, opts)
    expect(t).toMatchObject({ cut: true, noPrep: true, maxPerDayMin: 90 })
    expect(t.chunks[0].estMin).toBe(240)
  })
})
