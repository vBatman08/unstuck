import { describe, expect, it } from 'vitest'
import type { Task } from '../../types'
import { byDue, mergeItems, parseInbox, pruneInbox } from './inbox'
import type { InboxItem } from './triage'

const item = (uid: string, due = '2030-01-02T23:59', extra: Partial<InboxItem> = {}): InboxItem => ({
  uid, title: uid, due, originalDue: due, kind: 'homework', estMin: 30, ...extra,
})
const task = (uid: string) => ({ source: { type: 'canvas', uid } }) as unknown as Task

describe('parseInbox', () => {
  it('reads a saved list and keeps courseId as it is', () => {
    const raw = JSON.stringify({ v: 1, items: [item('a'), item('b', undefined, { courseId: '' }), item('c', undefined, { courseId: 'k1', courseName: 'Bio' })] })
    const out = parseInbox(raw)
    expect(out.map((i) => i.courseId)).toEqual([undefined, '', 'k1'])
    expect(out[2].courseName).toBe('Bio')
  })
  it('gives an empty list for missing, broken or wrongly shaped text', () => {
    expect(parseInbox(null)).toEqual([])
    expect(parseInbox('{nope')).toEqual([])
    expect(parseInbox('[]')).toEqual([])
    expect(parseInbox('{"v":1}')).toEqual([])
  })
  it('skips bad items and repeated uids but keeps the good ones', () => {
    const raw = JSON.stringify({
      v: 1,
      items: [item('a'), null, 7, { uid: 'x' }, { ...item('b'), kind: 'weird' }, { ...item('c'), due: 'soon' }, { ...item('d'), estMin: 'x' }, item('a'), item('e')],
    })
    expect(parseInbox(raw).map((i) => i.uid)).toEqual(['a', 'e'])
  })
})

describe('pruneInbox', () => {
  const now = '2030-01-01T12:00'
  it('drops items that are now tasks or already past', () => {
    const items = [item('a'), item('b'), item('c', '2029-12-31T10:00')]
    expect(pruneInbox(items, [task('a')], now).map((i) => i.uid)).toEqual(['b'])
  })
  it('keeps past items that were asked for, but never ones that became tasks', () => {
    const items = [item('c', '2029-12-31T10:00'), item('d', '2029-12-31T11:00')]
    expect(pruneInbox(items, [task('d')], now, new Set(['c', 'd'])).map((i) => i.uid)).toEqual(['c'])
  })
})

describe('the cap', () => {
  const now = '2030-01-01T12:00'
  const many = (n: number, due: string, tag: string) => Array.from({ length: n }, (_, k) => item(`${tag}${k}`, due))
  it('drops past items first, and no future item while a past one remains', () => {
    const future = many(3, '2030-02-01T10:00', 'f')
    const past = [item('p1', '2029-12-30T10:00'), item('p2', '2029-12-31T10:00')]
    const out = mergeItems([...future.slice(0, 2), past[0]], [past[1], future[2]], now, 4)
    expect(out.map((i) => i.uid)).toEqual(['f0', 'f1', 'p2', 'f2'])
  })
  it('keeps every future item when the past ones are enough to drop', () => {
    const out = mergeItems(many(5, '2030-02-01T10:00', 'f'), many(3, '2029-12-01T10:00', 'p'), now, 5)
    expect(out.map((i) => i.uid)).toEqual(['f0', 'f1', 'f2', 'f3', 'f4'])
  })
  it('only then drops the oldest on the list', () => {
    const out = mergeItems(many(3, '2030-02-01T10:00', 'f'), many(2, '2030-02-02T10:00', 'g'), now, 4)
    expect(out.map((i) => i.uid)).toEqual(['f1', 'f2', 'g0', 'g1'])
  })
  it('holds 500 by default', () => {
    expect(mergeItems(many(499, '2030-02-01T10:00', 'f'), many(10, '2030-02-02T10:00', 'g'), now)).toHaveLength(500)
  })
})

describe('a class that was deleted', () => {
  it('sends the item back to "class not chosen"', () => {
    const items = [item('a', undefined, { courseId: 'gone' }), item('b', undefined, { courseId: 'k1' }), item('c', undefined, { courseId: '' })]
    const out = pruneInbox(items, [], '2030-01-01T12:00', undefined, [{ id: 'k1' }])
    expect(out.map((i) => i.courseId)).toEqual([undefined, 'k1', ''])
    expect('courseId' in out[0]).toBe(false)
  })
})

describe('list helpers', () => {
  it('sorts soonest first', () => {
    expect(byDue([item('b', '2030-01-03T08:00'), item('a', '2030-01-02T08:00')]).map((i) => i.uid)).toEqual(['a', 'b'])
  })
  it('replaces an item added again', () => {
    const out = mergeItems([item('a'), item('b')], [item('a', undefined, { title: 'new' })])
    expect(out.map((i) => i.uid)).toEqual(['b', 'a'])
    expect(out[1].title).toBe('new')
  })
})
