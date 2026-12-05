import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const data: Record<string, string> = {}
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => void (data[k] = v),
    removeItem: (k: string) => void delete data[k],
  }
})

import type { ImportCandidate, Task } from '../../types'
import { useStore } from '../../store'
import { useSync } from '../sync/syncStore'
import { useInbox } from './inbox'
import { addPast, startImport } from './startImport'

const cand = (uid: string, extra: Partial<ImportCandidate> = {}): ImportCandidate => ({
  uid, title: uid, due: '2099-01-02T23:59', originalDue: '2099-01-02T23:59', kind: 'homework', estMin: 30, include: true, ...extra,
})
const task = (id: string, uid: string, extra: Partial<Task> = {}): Task => ({
  id, title: id, kind: 'test', due: '2099-01-02T23:59', originalDue: '2099-01-02T23:59', chunks: [], source: { type: 'canvas', uid }, createdOn: '2030-01-01', ...extra,
})

beforeEach(() => {
  useStore.getState().act.resetAll()
  useInbox.getState().clear()
  useSync.getState().setPending(null)
})

describe('startImport', () => {
  it('moves a changed date but keeps the task, its id and its kind', () => {
    useStore.getState().act.addTasks([task('t1', 'u1')])
    const r = startImport([cand('u1', { due: '2099-02-01T23:59', originalDue: '2099-02-01T23:59', kind: 'homework' })])
    const tasks = useStore.getState().state.tasks
    expect(r.updated).toBe(1)
    expect(tasks).toHaveLength(1)
    expect(tasks[0]).toMatchObject({ id: 't1', kind: 'test', due: '2099-02-01T23:59' })
  })

  it('never adds a second task for a stale candidate that matches by uid but has no existingTaskId', () => {
    useStore.getState().act.addTasks([task('t1', 'u1')])
    startImport([cand('u1', { originalDue: '2099-03-01T23:59', due: '2099-03-01T23:59' }), cand('u1', { originalDue: '2099-03-02T23:59', due: '2099-03-02T23:59' })])
    expect(useStore.getState().state.tasks.map((t) => t.id)).toEqual(['t1'])
  })

  it('puts new ones on the waiting list and clears the banner list', () => {
    useSync.getState().setPending({ feedId: 'f', candidates: [], newCount: 1, changedCount: 0, signature: 's' })
    const r = startImport([cand('a'), cand('b')])
    expect(r.added).toBe(2)
    expect(r.waiting).toBe(2)
    expect(useSync.getState().pending).toBeNull()
  })

  it('saves the link even when nothing is new', () => {
    const r1 = startImport([cand('a')])
    useInbox.getState().clear()
    useStore.getState().act.addTasks([task('t1', 'a', { originalDue: '2099-01-02T23:59' })])
    const r = startImport([cand('a')], { url: 'https://example.com/feed.ics' })
    expect(r1.added).toBe(1)
    expect(r.nothing).toBe(true)
    const feeds = useStore.getState().state.feeds
    expect(feeds).toHaveLength(1)
    expect(feeds[0]).toMatchObject({ kind: 'canvas', url: 'https://example.com/feed.ics' })
    expect(feeds[0].lastImported).toBeTruthy()
    // and a later import with another link updates that feed rather than adding one
    startImport([cand('a')], { url: 'https://example.com/other.ics' })
    expect(useStore.getState().state.feeds).toHaveLength(1)
    expect(useStore.getState().state.feeds[0].url).toBe('https://example.com/other.ics')
  })

  it('returns past ones without listing them, and addPast lists them', () => {
    const p = cand('old', { include: false, due: '2000-01-01T10:00', originalDue: '2000-01-01T10:00' })
    const r = startImport([p])
    expect(r.past).toEqual([p])
    expect(r.waiting).toBe(0)
    expect(useInbox.getState().items).toHaveLength(0)
    expect(addPast(r.past)).toEqual(['old'])
    expect(useInbox.getState().items.map((i) => i.uid)).toEqual(['old'])
  })

  it('a waiting item follows Canvas: due dates and title move, class and place stay', () => {
    useStore.getState().act.addCourse({ id: 'c9', name: 'Bio', color: 0, dailyHomeworkMin: 0, homeworkDays: [] })
    startImport([cand('a', { courseName: 'Bio' }), cand('b')])
    useInbox.getState().patch((i) => (i.uid === 'a' ? { ...i, courseId: 'c9' } : i))
    const r = startImport([cand('a', { title: 'A renamed', due: '2099-05-01T10:00', originalDue: '2099-05-01T10:00' })])
    expect(r.added).toBe(0)
    const items = useInbox.getState().items
    expect(items.map((i) => i.uid)).toEqual(['a', 'b'])
    expect(items[0]).toMatchObject({ title: 'A renamed', due: '2099-05-01T10:00', originalDue: '2099-05-01T10:00', courseId: 'c9' })
  })
})
