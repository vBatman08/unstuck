import { describe, expect, it } from 'vitest'
import type { ImportCandidate, Task } from '../../types'
import { bannerText, diffFeed, diffSignature } from './diff'

const cand = (uid: string, originalDue: string, extra: Partial<ImportCandidate> = {}): ImportCandidate => ({
  uid,
  title: uid,
  due: originalDue,
  originalDue,
  kind: 'homework',
  estMin: 45,
  include: true,
  ...extra,
})
const task = (id: string, uid: string, originalDue: string) => ({ id, originalDue, source: { type: 'canvas', uid } }) as unknown as Task

describe('diffFeed', () => {
  it('finds a new assignment', () => {
    const d = diffFeed([cand('a', '2030-01-02T23:59')], { tasks: [], ignoredUids: [] })
    expect(d).toMatchObject({ newCount: 1, changedCount: 0 })
    expect(d.candidates).toHaveLength(1)
  })
  it('finds an imported one whose original due date changed', () => {
    const t = task('t1', 'a', '2030-01-02T23:59')
    const d = diffFeed([cand('a', '2030-01-05T23:59', { existingTaskId: 't1' })], { tasks: [t], ignoredUids: [] })
    expect(d).toMatchObject({ newCount: 0, changedCount: 1 })
  })
  it('skips an ignored uid', () => {
    const d = diffFeed([cand('a', '2030-01-02T23:59')], { tasks: [], ignoredUids: ['a'] })
    expect(d.candidates).toEqual([])
  })
  it('skips one already imported with the same date', () => {
    const t = task('t1', 'a', '2030-01-02T23:59')
    const d = diffFeed([cand('a', '2030-01-02T23:59', { existingTaskId: 't1' })], { tasks: [t], ignoredUids: [] })
    expect(d).toEqual({ candidates: [], newCount: 0, changedCount: 0 })
  })
  it('skips past ones (include false)', () => {
    const d = diffFeed([cand('a', '2000-01-02T23:59', { include: false })], { tasks: [], ignoredUids: [] })
    expect(d.candidates).toEqual([])
  })
  it('returns nothing for an empty feed', () => {
    expect(diffFeed([], { tasks: [], ignoredUids: [] })).toEqual({ candidates: [], newCount: 0, changedCount: 0 })
  })
  it('counts both kinds together', () => {
    const t = task('t1', 'b', '2030-01-02T23:59')
    const d = diffFeed([cand('a', '2030-01-03T23:59'), cand('b', '2030-01-09T23:59', { existingTaskId: 't1' })], { tasks: [t], ignoredUids: [] })
    expect(d).toMatchObject({ newCount: 1, changedCount: 1 })
    expect(d.candidates).toHaveLength(2)
  })
})

describe('diffSignature', () => {
  it('ignores order and changes when a date changes', () => {
    const a = cand('a', '2030-01-02T23:59')
    const b = cand('b', '2030-01-03T23:59')
    expect(diffSignature([a, b])).toBe(diffSignature([b, a]))
    expect(diffSignature([a])).not.toBe(diffSignature([cand('a', '2030-01-04T23:59')]))
  })
})

describe('diffFeed with a waiting list', () => {
  it('never counts a waiting uid as new', () => {
    const d = diffFeed([cand('a', '2030-01-02T23:59'), cand('b', '2030-01-03T23:59')], { tasks: [], ignoredUids: [] }, new Set(['a']))
    expect(d).toMatchObject({ newCount: 1, changedCount: 0 })
    expect(d.candidates.map((c) => c.uid)).toEqual(['b'])
  })
  it('still reports a changed date for a task, and works with an empty set', () => {
    const t = task('t1', 'a', '2030-01-02T23:59')
    const c = cand('a', '2030-01-05T23:59', { existingTaskId: 't1' })
    expect(diffFeed([c], { tasks: [t], ignoredUids: [] }, new Set(['a']))).toMatchObject({ changedCount: 1 })
    expect(diffFeed([cand('z', '2030-01-02T23:59')], { tasks: [], ignoredUids: [] }, new Set())).toMatchObject({ newCount: 1 })
  })
})

describe('bannerText', () => {
  it('uses singular and plural and omits a zero part', () => {
    expect(bannerText(2, 1)).toBe('Canvas has 2 new assignments and 1 changed date.')
    expect(bannerText(1, 0)).toBe('Canvas has 1 new assignment.')
    expect(bannerText(0, 3)).toBe('Canvas has 3 changed dates.')
    expect(bannerText(0, 0)).toBe('')
  })
})
