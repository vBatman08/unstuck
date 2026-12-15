import { describe, expect, it } from 'vitest'
import { reducers as R } from '../../engine/actions'
import { initialState } from '../../engine/initial'
import type { AppState, Chunk, Course, Task } from '../../types'
import { homeworkLoggedMin } from './homework'
import { mergePlans, samePayload, syncPayload } from './merge'

const chunk = (id: string, estMin = 60, extra: Partial<Chunk> = {}): Chunk => ({ id, title: id, estMin, loggedMin: 0, done: false, ...extra })
const task = (id: string, chunks: Chunk[] = [chunk(`${id}-c1`)], extra: Partial<Task> = {}): Task => ({
  id, title: id, kind: 'project', due: '2026-12-20T09:00', originalDue: '2026-12-20T09:00',
  chunks, source: { type: 'manual' }, createdOn: '2026-12-01', ...extra,
})
const course = (id: string, extra: Partial<Course> = {}): Course => ({ id, name: id, color: 0, dailyHomeworkMin: 30, homeworkDays: [1, 2, 3, 4, 5], ...extra })

function start(): AppState {
  let s = initialState()
  s = R.addCourse(s, course('c1'))
  s = R.addCourse(s, course('c2'))
  s = R.addTasks(s, [task('t1', [chunk('a'), chunk('b'), chunk('c')]), task('t2', [chunk('d', 90)])])
  s = R.addBlock(s, { date: '2026-12-14', start: '18:00', minutes: 120, id: 'blk1' })
  return s
}
const chunkOf = (s: AppState, id: string) => s.tasks.flatMap((t) => t.chunks).find((c) => c.id === id)
const logSum = (s: AppState, chunkId: string) => s.workLog.filter((w) => w.chunkId === chunkId).reduce((n, w) => n + w.minutes, 0)
const D = '2026-12-14'

describe('mergePlans: fields', () => {
  it('checks off on one side while the title changes on the other', () => {
    const base = start()
    const local = R.completeChunk(base, { chunkId: 'a', date: D })
    const remote = R.updateTask(base, { id: 't1', patch: { title: 'Renamed' } })
    const m = mergePlans(base, local, remote)
    expect(m.tasks[0].title).toBe('Renamed')
    expect(chunkOf(m, 'a')).toMatchObject({ done: true, doneOn: D, loggedMin: 60 })
    expect(mergePlans(base, remote, local)).toEqual(m)
  })

  it('remote wins when both change the same field; the other fields still merge', () => {
    const base = start()
    const local = R.updateTask(R.updateTask(base, { id: 't1', patch: { title: 'Mine' } }), { id: 't1', patch: { maxPerDayMin: 30 } })
    const remote = R.updateTask(base, { id: 't1', patch: { title: 'Theirs' } })
    const m = mergePlans(base, local, remote)
    expect(m.tasks[0]).toMatchObject({ title: 'Theirs', maxPerDayMin: 30 })
  })

  it('with no base the result is the remote copy, keeping this device\'s own fields', () => {
    const local = { ...start(), feeds: [{ id: 'f1', kind: 'canvas' as const, label: 'Canvas', url: 'https://example.invalid/feed' }] }
    local.settings = { ...local.settings, theme: 'dark', supporter: true }
    const remote = R.addTasks(initialState(), [task('x')])
    const m = mergePlans(null, local, remote)
    expect(m.tasks.map((t) => t.id)).toEqual(['x'])
    expect(m.settings.theme).toBe('dark')
    expect(m.settings.supporter).toBe(true)
  })

  it('never syncs theme, supporter or feed links, and always keeps the local ones', () => {
    const base = start()
    let local = { ...base, feeds: [{ id: 'f1', kind: 'canvas' as const, label: 'Canvas', url: 'https://example.invalid/secret' }] }
    local = { ...local, settings: { ...local.settings, theme: 'dark', supporter: true } }
    const remote = { ...base, feeds: [{ id: 'f1', kind: 'canvas' as const, label: 'Canvas' }], settings: { ...base.settings, theme: 'light', sounds: true } }
    const m = mergePlans({ ...base, feeds: [{ id: 'f1', kind: 'canvas', label: 'Canvas' }] }, local, remote)
    expect(m.settings.theme).toBe('dark')
    expect(m.settings.supporter).toBe(true)
    expect(m.settings.sounds).toBe(true)
    expect(m.feeds[0].url).toBe('https://example.invalid/secret')
    const p = syncPayload(local)
    expect('theme' in p.settings).toBe(false)
    expect('supporter' in p.settings).toBe(false)
    expect('url' in p.feeds[0]).toBe(false)
    expect(JSON.stringify(p)).not.toContain('secret')
    expect(samePayload(local, { ...local, settings: { ...local.settings, theme: 'light' } })).toBe(true)
  })

  it('ignoredUids added on either side stay', () => {
    const base = start()
    const m = mergePlans(base, { ...base, ignoredUids: ['u1'] }, { ...base, ignoredUids: ['u2'] })
    expect([...m.ignoredUids].sort()).toEqual(['u1', 'u2'])
  })

  it('lastRolloverDate is the later one', () => {
    const base = { ...start(), lastRolloverDate: '2026-12-10' }
    const m = mergePlans(base, { ...base, lastRolloverDate: '2026-12-13' }, { ...base, lastRolloverDate: '2026-12-12' })
    expect(m.lastRolloverDate).toBe('2026-12-13')
  })
})

describe('mergePlans: lists', () => {
  it('delete on one side, edit on the other: kept; delete against no change: deleted', () => {
    const base = start()
    const gone = R.deleteTask(base, { id: 't2' })
    const edited = R.updateTask(base, { id: 't2', patch: { title: 'Edited' } })
    const kept = mergePlans(base, gone, edited)
    expect(kept.tasks.find((t) => t.id === 't2')?.title).toBe('Edited')
    expect(mergePlans(base, edited, gone).tasks.find((t) => t.id === 't2')?.title).toBe('Edited')
    expect(mergePlans(base, gone, base).tasks.map((t) => t.id)).toEqual(['t1'])
    expect(mergePlans(base, base, gone).tasks.map((t) => t.id)).toEqual(['t1'])
  })

  it('a chunk deleted on one side and logged on the other is kept', () => {
    const base = start()
    const local = R.deleteChunk(base, { taskId: 't1', chunkId: 'b' })
    const remote = R.logChunkTime(base, { chunkId: 'b', minutes: 20, date: D })
    const m = mergePlans(base, local, remote)
    expect(chunkOf(m, 'b')?.loggedMin).toBe(20)
  })

  it('reorder on one side plus an add on the other', () => {
    const base = start()
    const local = R.reorderChunks(base, { taskId: 't1', chunkIds: ['c', 'a', 'b'] })
    const remote = R.addChunk(base, { taskId: 't1', chunk: chunk('e') })
    const m = mergePlans(base, local, remote)
    expect(m.tasks[0].chunks.map((c) => c.id)).toEqual(['c', 'a', 'b', 'e'])
    const flipped = mergePlans(base, remote, local)
    expect(flipped.tasks[0].chunks.map((c) => c.id)).toEqual(['c', 'a', 'b', 'e'])
  })

  it('order is the remote\'s, then local additions', () => {
    const base = start()
    const local = R.addCourse(base, course('c3'))
    const remote = R.addCourse(base, course('c4'))
    expect(mergePlans(base, local, remote).courses.map((c) => c.id)).toEqual(['c1', 'c2', 'c4', 'c3'])
  })

  it('both reordered: the remote order wins', () => {
    const base = start()
    const local = R.reorderChunks(base, { taskId: 't1', chunkIds: ['b', 'a', 'c'] })
    const remote = R.reorderChunks(base, { taskId: 't1', chunkIds: ['c', 'b', 'a'] })
    expect(mergePlans(base, local, remote).tasks[0].chunks.map((c) => c.id)).toEqual(['c', 'b', 'a'])
  })

  it('dayBlocks on different dates both stay; same date merges by block id', () => {
    const base = start()
    const local = R.addBlock(base, { date: '2026-12-15', start: '17:00', minutes: 60, id: 'l1' })
    const remote = R.addBlock(base, { date: '2026-12-16', start: '17:00', minutes: 45, id: 'r1' })
    const m = mergePlans(base, local, remote)
    expect(Object.keys(m.dayBlocks).sort()).toEqual([D, '2026-12-15', '2026-12-16'])
    const l2 = R.addBlock(base, { date: D, start: '10:00', minutes: 30, id: 'l2' })
    const r2 = R.addBlock(base, { date: D, start: '14:00', minutes: 30, id: 'r2' })
    expect(mergePlans(base, l2, r2).dayBlocks[D].map((b) => b.id)).toEqual(['l2', 'r2', 'blk1'])
  })

  it('a day reset on one side and a block added on the other keeps the block', () => {
    const base = start()
    const local = R.resetDay(base, { date: D })
    const remote = R.addBlock(base, { date: D, start: '10:00', minutes: 30, id: 'r2' })
    expect(mergePlans(base, local, remote).dayBlocks[D]).toHaveLength(2)
    expect(mergePlans(base, local, base).dayBlocks[D]).toBeUndefined()
  })

  it('prep rules inside a class merge by id', () => {
    const base = R.addCourse(initialState(), course('c1', { prepRules: [{ id: 'p1', type: 'quiz', minutes: 20 }] }))
    const local = R.updateCourse(base, { id: 'c1', patch: { prepRules: [{ id: 'p1', type: 'quiz', minutes: 20 }, { id: 'p2', word: 'lab', minutes: 40 }] } })
    const remote = R.updateCourse(base, { id: 'c1', patch: { prepRules: [{ id: 'p1', type: 'quiz', minutes: 30 }] } })
    expect(mergePlans(base, local, remote).courses[0].prepRules).toEqual([{ id: 'p1', type: 'quiz', minutes: 30 }, { id: 'p2', word: 'lab', minutes: 40 }])
  })
})

describe('mergePlans: work', () => {
  it('both sides log time on the same chunk: it adds', () => {
    const base = R.logChunkTime(start(), { chunkId: 'a', minutes: 10, date: D })
    const local = R.logChunkTime(base, { chunkId: 'a', minutes: 15, date: D })
    const remote = R.logChunkTime(base, { chunkId: 'a', minutes: 25, date: D })
    const m = mergePlans(base, local, remote)
    expect(logSum(m, 'a')).toBe(50)
    expect(chunkOf(m, 'a')?.loggedMin).toBe(50)
    expect(logSum(mergePlans(base, remote, local), 'a')).toBe(50)
  })

  it('both sides finish the same chunk: the time does not double', () => {
    const base = start()
    const local = R.completeChunk(base, { chunkId: 'a', date: D })
    const remote = R.completeChunk(base, { chunkId: 'a', date: D })
    const m = mergePlans(base, local, remote)
    expect(logSum(m, 'a')).toBe(60)
    expect(chunkOf(m, 'a')).toMatchObject({ done: true, loggedMin: 60 })
    const l2 = R.completeChunk(base, { chunkId: 'a', date: '2026-12-13', minutes: 70 })
    const r2 = R.completeChunk(base, { chunkId: 'a', date: D, minutes: 50 })
    expect(logSum(mergePlans(base, l2, r2), 'a')).toBe(70)
    expect(logSum(mergePlans(base, r2, l2), 'a')).toBe(70)
    expect(chunkOf(mergePlans(base, l2, r2), 'a')?.doneOn).toBe('2026-12-13')
  })

  it('undo on one side with a log on the other', () => {
    const base = R.logChunkTime(start(), { chunkId: 'a', minutes: 30, date: D })
    const local = R.undoWork(base, { date: D, chunkId: 'a' })
    const remote = R.logChunkTime(base, { chunkId: 'a', minutes: 10, date: D })
    const m = mergePlans(base, local, remote)
    expect(logSum(m, 'a')).toBe(10)
    expect(chunkOf(m, 'a')?.loggedMin).toBe(10)
    expect(logSum(mergePlans(base, remote, local), 'a')).toBe(10)
  })

  it('an undo never drives the log below zero', () => {
    const base = R.logChunkTime(start(), { chunkId: 'a', minutes: 30, date: D })
    const gone = R.undoWork(base, { date: D, chunkId: 'a' })
    const m = mergePlans(base, gone, gone)
    expect(logSum(m, 'a')).toBe(0)
    const both = mergePlans(base, gone, R.undoWork(R.logChunkTime(R.undoWork(base, { date: D, chunkId: 'a' }), { chunkId: 'a', minutes: 5, date: D }), { date: D, chunkId: 'a' }))
    expect(logSum(both, 'a')).toBe(0)
  })

  it('an undone check-off on one side survives a log on the other', () => {
    const base = R.completeChunk(start(), { chunkId: 'a', date: D })
    const local = R.undoWork(base, { date: D, chunkId: 'a' })
    const remote = R.logChunkTime(base, { chunkId: 'a', minutes: 5, date: D })
    const m = mergePlans(base, local, remote)
    expect(chunkOf(m, 'a')).toMatchObject({ done: false, loggedMin: 5 })
  })

  it('homework finished on both sides counts once; the larger one is kept', () => {
    const base = start()
    const local = R.completeHomework(base, { courseId: 'c1', date: D, minutes: 30 })
    const remote = R.completeHomework(base, { courseId: 'c1', date: D, minutes: 45 })
    for (const m of [mergePlans(base, local, remote), mergePlans(base, remote, local)]) {
      expect(homeworkLoggedMin(m, 'c1', D)).toBe(45)
      expect(m.homeworkDone).toEqual([{ date: D, courseId: 'c1', loggedMin: 45 }])
    }
  })

  it('homework finished on one side after partial logging on the other', () => {
    const base = start()
    const local = R.completeHomework(base, { courseId: 'c1', date: D, minutes: 30 })
    const remote = { ...base, workLog: [...base.workLog, { date: D, minutes: 10, homeworkCourseId: 'c1' }] }
    const m = mergePlans(base, local, remote)
    expect(homeworkLoggedMin(m, 'c1', D)).toBe(40)
    expect(m.homeworkDone).toEqual([{ date: D, courseId: 'c1', loggedMin: 40 }])
  })

  it('homework undone on one side and unchanged on the other is gone', () => {
    const base = R.completeHomework(start(), { courseId: 'c1', date: D, minutes: 30 })
    const local = R.undoWork(base, { date: D, homeworkCourseId: 'c1' })
    const m = mergePlans(base, local, base)
    expect(m.homeworkDone).toEqual([])
    expect(homeworkLoggedMin(m, 'c1', D)).toBe(0)
  })

  it('rollover run on both sides on the same day does not double the pushed minutes', () => {
    const base = { ...start(), lastRolloverDate: '2026-12-13' }
    const entry = { date: '2026-12-13', minutes: 40, chunkId: 'a', reason: 'rollover' as const }
    const hw = { date: '2026-12-13', minutes: 30, homeworkCourseId: 'c1', reason: 'rollover' as const }
    const local = { ...base, lastRolloverDate: D, pushLog: [entry, hw] }
    const remote = { ...base, lastRolloverDate: D, pushLog: [entry, hw] }
    expect(mergePlans(base, local, remote).pushLog).toEqual([entry, hw])
    // Same day and item, slightly different minutes: still one entry.
    const remote2 = { ...remote, pushLog: [{ ...entry, minutes: 35 }, hw] }
    const m = mergePlans(base, local, remote2)
    expect(m.pushLog.filter((e) => e.chunkId === 'a')).toEqual([{ ...entry, minutes: 35 }])
    expect(m.pushLog).toHaveLength(2)
  })

  it('push entries from both sides add; a manual push undone on one side goes', () => {
    const base = start()
    const local = R.pushChunk(base, { chunkId: 'a', today: D })
    const remote = R.pushChunk(base, { chunkId: 'd', today: D })
    expect(mergePlans(base, local, remote).pushLog).toHaveLength(2)
    expect(mergePlans(local, base, local).pushLog).toHaveLength(0)
  })
})

describe('mergePlans: idempotence', () => {
  it('merge(base, x, x) is x, and merging the result again changes nothing', () => {
    const base = start()
    let x = R.completeChunk(base, { chunkId: 'a', date: D })
    x = R.logChunkTime(x, { chunkId: 'b', minutes: 15, date: D })
    x = R.completeHomework(x, { courseId: 'c1', date: D, minutes: 20 })
    x = R.pushChunk(x, { chunkId: 'd', today: D })
    x = R.addChunk(x, { taskId: 't2', chunk: chunk('z') })
    // With no base (first connect, a restored copy) identical means the same.
    const m = mergePlans(null, x, x)
    expect(m).toEqual(x)
    expect(mergePlans(m, m, m)).toEqual(m)
    // With a base, two identical edits that are not logged time are still one edit.
    const y = R.addChunk(R.updateTask(base, { id: 't1', patch: { title: 'Same edit' } }), { taskId: 't2', chunk: chunk('z') })
    expect(mergePlans(base, y, y)).toEqual(y)
  })

  it('equal minutes on both sides are two real sessions', () => {
    const base = start()
    const web = R.logChunkTime(base, { chunkId: 'a', minutes: 25, date: D })
    const mac = R.logChunkTime(base, { chunkId: 'a', minutes: 25, date: D })
    expect(logSum(mergePlans(base, web, mac), 'a')).toBe(50)
    expect(chunkOf(mergePlans(base, web, mac), 'a')?.loggedMin).toBe(50)
  })

  it('merging with no local change gives exactly the remote', () => {
    const base = start()
    let remote = R.logChunkTime(base, { chunkId: 'a', minutes: 15, date: D })
    remote = R.logChunkTime(remote, { chunkId: 'b', minutes: 5, date: D })
    remote = R.logChunkTime(remote, { chunkId: 'a', minutes: 5, date: D })
    remote = R.deleteTask(remote, { id: 't2' })
    expect(mergePlans(base, base, remote)).toEqual(remote)
  })

  it('merging a remote that only the local side changed gives the local copy', () => {
    const base = start()
    const local = R.updateTask(R.logChunkTime(base, { chunkId: 'a', minutes: 15, date: D }), { id: 't1', patch: { title: 'New' } })
    expect(mergePlans(base, local, base)).toEqual(local)
  })
})

// ---------- randomised ----------

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function randomAction(s: AppState, rand: () => number, tag: string): AppState {
  const pick = <T,>(xs: T[]): T | undefined => xs[Math.floor(rand() * xs.length)]
  const chunks = s.tasks.flatMap((t) => t.chunks.map((c) => ({ t, c })))
  const date = pick(['2026-12-13', '2026-12-14', '2026-12-15'])!
  const minutes = 5 * (1 + Math.floor(rand() * 8))
  const id = `${tag}${Math.floor(rand() * 1e9)}`
  switch (Math.floor(rand() * 22)) {
    case 0: { const x = pick(chunks); return x ? R.completeChunk(s, { chunkId: x.c.id, date }) : s }
    case 1: case 2: { const x = pick(chunks); return x ? R.logChunkTime(s, { chunkId: x.c.id, minutes, date }) : s }
    case 3: { const x = pick(chunks); return x ? R.undoWork(s, { chunkId: x.c.id, date }) : s }
    case 4: { const x = pick(chunks); return x ? R.uncompleteChunk(s, { chunkId: x.c.id }) : s }
    case 5: { const x = pick(s.tasks); return x ? R.updateTask(s, { id: x.id, patch: { title: `T${id}` } }) : s }
    case 6: { const x = pick(s.tasks); return x && rand() < 0.3 ? R.deleteTask(s, { id: x.id }) : s }
    case 7: return R.addTasks(s, [task(`t${id}`, [chunk(`k${id}`, 30), chunk(`m${id}`, 45)])])
    case 8: { const x = pick(s.tasks); return x ? R.addChunk(s, { taskId: x.id, chunk: chunk(`k${id}`, 20) }) : s }
    case 9: { const x = pick(chunks); return x && rand() < 0.4 ? R.deleteChunk(s, { taskId: x.t.id, chunkId: x.c.id }) : s }
    case 10: { const x = pick(s.tasks); return x ? R.reorderChunks(s, { taskId: x.id, chunkIds: [...x.chunks.map((c) => c.id)].reverse() }) : s }
    case 11: { const c = pick(s.courses); return c ? R.completeHomework(s, { courseId: c.id, date, minutes }) : s }
    case 12: { const c = pick(s.courses); return c ? R.undoWork(s, { date, homeworkCourseId: c.id }) : s }
    case 13: { const c = pick(s.courses); return c ? R.skipHomework(s, { courseId: c.id, date }) : s }
    case 14: { const x = pick(chunks); return x ? R.pushChunk(s, { chunkId: x.c.id, today: date }) : s }
    case 15: return R.addBlock(s, { date, start: `${String(8 + Math.floor(rand() * 12)).padStart(2, '0')}:00`, minutes: 30, id })
    case 16: { const b = pick(s.dayBlocks[date] ?? []); return b ? R.removeBlock(s, { date, id: b.id }) : s }
    case 17: return R.addCourse(s, course(`c${id}`))
    case 18: { const x = pick(chunks); return x ? R.needMoreTime(s, { chunkId: x.c.id, minutes: 15 }) : s }
    case 19: { const x = pick(s.tasks); return x ? R.finishTask(s, { taskId: x.id, date }) : s }
    case 20: return R.updateSettings(s, { sounds: rand() < 0.5, theme: rand() < 0.5 ? 'dark' : 'light' })
    default: return R.addWeeklyBlock(s, { weekday: Math.floor(rand() * 7), start: `${String(6 + Math.floor(rand() * 14)).padStart(2, '0')}:00`, minutes: 30, id })
  }
}

function checkInvariants(s: AppState) {
  const sums = new Map<string, number>()
  for (const w of s.workLog) if (w.chunkId) sums.set(w.chunkId, (sums.get(w.chunkId) ?? 0) + w.minutes)
  for (const w of s.workLog) expect(w.minutes).toBeGreaterThan(0)
  for (const t of s.tasks) for (const c of t.chunks) expect(c.loggedMin).toBe(sums.get(c.id) ?? 0)
  const unique = (ids: string[]) => expect(new Set(ids).size).toBe(ids.length)
  unique(s.tasks.map((t) => t.id))
  unique(s.tasks.flatMap((t) => t.chunks.map((c) => c.id)))
  unique(s.courses.map((c) => c.id))
  unique(s.weeklyBlocks.map((b) => b.id))
  unique(Object.values(s.dayBlocks).flat().map((b) => b.id))
  unique(s.homeworkDone.map((h) => `${h.date}|${h.courseId}`))
}
const doneIds = (s: AppState) => s.tasks.flatMap((t) => t.chunks.filter((c) => c.done).map((c) => c.id)).sort()
const totalMin = (s: AppState) => s.workLog.reduce((n, w) => n + w.minutes, 0)

describe('mergePlans: random action sequences', () => {
  it('keeps its invariants over 300 random pairs of histories', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rand = rng(seed)
      let base = start()
      for (let i = 0; i < 4; i++) base = randomAction(base, rand, 'b')
      let local = base
      let remote = base
      const nl = Math.floor(rand() * 8)
      const nr = Math.floor(rand() * 8)
      for (let i = 0; i < nl; i++) local = randomAction(local, rand, 'l')
      for (let i = 0; i < nr; i++) remote = randomAction(remote, rand, 'r')

      const m = mergePlans(base, local, remote)
      const m2 = mergePlans(base, remote, local)
      checkInvariants(m)
      checkInvariants(m2)
      expect(doneIds(m), `seed ${seed} done`).toEqual(doneIds(m2))
      expect(totalMin(m), `seed ${seed} minutes`).toBe(totalMin(m2))
      expect(m.tasks.map((t) => t.id).sort(), `seed ${seed} tasks`).toEqual(m2.tasks.map((t) => t.id).sort())
      // No local change: exactly the remote. No remote change: exactly the local.
      expect(mergePlans(base, base, remote), `seed ${seed} unchanged local`).toEqual({ ...remote, settings: { ...remote.settings, theme: base.settings.theme, supporter: base.settings.supporter } })
      expect(mergePlans(base, local, base), `seed ${seed} unchanged remote`).toEqual(local)
      // Same copy on both sides is that copy.
      expect(mergePlans(null, local, local), `seed ${seed} same`).toEqual(local)
      // Merging again with the result as the base changes nothing.
      expect(mergePlans(m, m, m)).toEqual(m)
    }
  })
})
