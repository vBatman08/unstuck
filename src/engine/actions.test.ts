import { describe, expect, it } from 'vitest'
import { defaultMaxPerDay, reducers as R } from './actions'
import { initialState } from './initial'
import type { AppState, Chunk, Course, ImportCandidate, Task } from '../types'

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o)
    for (const v of Object.values(o as object)) deepFreeze(v)
  }
  return o
}

const chunk = (id: string, estMin = 60, extra: Partial<Chunk> = {}): Chunk => ({
  id, title: id, estMin, loggedMin: 0, done: false, ...extra,
})
const task = (id: string, chunks: Chunk[] = [chunk(`${id}-c1`)], extra: Partial<Task> = {}): Task => ({
  id, title: id, kind: 'project', due: '2026-12-10T09:00', originalDue: '2026-12-10T09:00',
  chunks, source: { type: 'manual' }, createdOn: '2026-12-01', ...extra,
})
const course = (id: string, extra: Partial<Course> = {}): Course => ({
  id, name: id, color: 0, dailyHomeworkMin: 30, homeworkDays: [1, 2, 3, 4, 5], ...extra,
})
const base = (extra: Partial<AppState> = {}): AppState => deepFreeze({ ...initialState(), ...extra })

const sumLog = (s: AppState, chunkId: string) =>
  s.workLog.filter((w) => w.chunkId === chunkId).reduce((a, w) => a + w.minutes, 0)
function expectInvariant(s: AppState) {
  for (const t of s.tasks) for (const c of t.chunks) expect(c.loggedMin).toBe(sumLog(s, c.id))
}
const getChunk = (s: AppState, id: string) => s.tasks.flatMap((t) => t.chunks).find((c) => c.id === id)!

describe('courses', () => {
  it('adds, updates and deletes (tasks keep existing, lose courseId)', () => {
    let s = R.addCourse(base(), course('c1'))
    s = R.updateCourse(s, { id: 'c1', patch: { name: 'Econ', dailyHomeworkMin: 45 } })
    expect(s.courses[0]).toMatchObject({ name: 'Econ', dailyHomeworkMin: 45 })
    s = R.addTasks(s, [task('t1', undefined, { courseId: 'c1' })])
    s = R.deleteCourse(s, { id: 'c1' })
    expect(s.courses).toHaveLength(0)
    expect(s.tasks).toHaveLength(1)
    expect('courseId' in s.tasks[0]).toBe(false)
  })
})

describe('tasks and chunks', () => {
  it('addTasks, updateTask, setTaskCut, deleteTask', () => {
    let s = R.addTasks(base(), [task('t1'), task('t2')])
    expect(s.tasks).toHaveLength(2)
    s = R.updateTask(s, { id: 't1', patch: { title: 'New' } })
    expect(s.tasks[0].title).toBe('New')
    s = R.setTaskCut(s, { id: 't1', cut: true })
    expect(s.tasks[0].cut).toBe(true)
    s = R.setTaskCut(s, { id: 't1', cut: false })
    expect(s.tasks[0].cut).toBeUndefined()
    s = R.deleteTask(s, { id: 't1' })
    expect(s.tasks.map((t) => t.id)).toEqual(['t2'])
  })
  it('add/update/delete/reorder chunks', () => {
    let s = R.addTasks(base(), [task('t1', [chunk('a'), chunk('b')])])
    s = R.addChunk(s, { taskId: 't1', chunk: chunk('c', 20) })
    expect(s.tasks[0].chunks.map((c) => c.id)).toEqual(['a', 'b', 'c'])
    s = R.updateChunk(s, { taskId: 't1', chunkId: 'c', patch: { estMin: 25, title: 'C' } })
    expect(getChunk(s, 'c')).toMatchObject({ estMin: 25, title: 'C' })
    s = R.reorderChunks(s, { taskId: 't1', chunkIds: ['c', 'a', 'b'] })
    expect(s.tasks[0].chunks.map((c) => c.id)).toEqual(['c', 'a', 'b'])
    s = R.deleteChunk(s, { taskId: 't1', chunkId: 'a' })
    expect(s.tasks[0].chunks.map((c) => c.id)).toEqual(['c', 'b'])
  })
  it('reorder keeps unlisted chunks and ignores unknown ids', () => {
    const s = R.reorderChunks(base({ tasks: [task('t1', [chunk('a'), chunk('b'), chunk('c')])] }), {
      taskId: 't1', chunkIds: ['c', 'zzz'],
    })
    expect(s.tasks[0].chunks.map((c) => c.id)).toEqual(['c', 'a', 'b'])
  })
})

describe('work', () => {
  const start = () => base({ tasks: [task('t1', [chunk('a', 60), chunk('b', 30)])] })

  it('completeChunk logs remaining estimate by default', () => {
    let s = R.logChunkTime(start(), { chunkId: 'a', minutes: 20, date: '2026-12-01' })
    s = R.completeChunk(s, { chunkId: 'a', date: '2026-12-02' })
    expect(getChunk(s, 'a')).toMatchObject({ done: true, doneOn: '2026-12-02', loggedMin: 60 })
    expect(s.workLog.at(-1)).toEqual({ date: '2026-12-02', minutes: 40, chunkId: 'a' })
    expectInvariant(s)
  })
  it('completeChunk with fewer minutes (finish early)', () => {
    const s = R.completeChunk(start(), { chunkId: 'a', minutes: 25, date: '2026-12-02' })
    expect(getChunk(s, 'a')).toMatchObject({ done: true, loggedMin: 25 })
    expectInvariant(s)
  })
  it('completeChunk is a no-op on a done chunk', () => {
    const s = R.completeChunk(start(), { chunkId: 'a', date: '2026-12-02' })
    expect(R.completeChunk(s, { chunkId: 'a', date: '2026-12-03' })).toBe(s)
  })
  it('logChunkTime is partial progress', () => {
    const s = R.logChunkTime(start(), { chunkId: 'a', minutes: 15, date: '2026-12-02' })
    expect(getChunk(s, 'a')).toMatchObject({ done: false, loggedMin: 15 })
    expectInvariant(s)
  })
  it('logChunkTime ignores non-positive minutes', () => {
    const s = start()
    expect(R.logChunkTime(s, { chunkId: 'a', minutes: 0, date: '2026-12-02' })).toBe(s)
  })
  it('uncompleteChunk keeps logged time', () => {
    let s = R.completeChunk(start(), { chunkId: 'a', date: '2026-12-02' })
    s = R.uncompleteChunk(s, { chunkId: 'a' })
    const c = getChunk(s, 'a')
    expect(c.done).toBe(false)
    expect('doneOn' in c).toBe(false)
    expect(c.loggedMin).toBe(60)
    expectInvariant(s)
  })
  it('pushChunk sets notBefore and records once per day', () => {
    let s = R.logChunkTime(start(), { chunkId: 'a', minutes: 10, date: '2026-12-02' })
    s = R.pushChunk(s, { chunkId: 'a', today: '2026-12-02' })
    s = R.pushChunk(s, { chunkId: 'a', today: '2026-12-02' })
    expect(getChunk(s, 'a').notBefore).toBe('2026-12-03')
    expect(s.pushLog).toEqual([{ date: '2026-12-02', minutes: 50, chunkId: 'a', reason: 'manual' }])
    s = R.pushChunk(s, { chunkId: 'a', today: '2026-12-03' })
    expect(s.pushLog).toHaveLength(2)
    expect(getChunk(s, 'a').notBefore).toBe('2026-12-04')
  })
  it('needMoreTime adds to estMin', () => {
    const s = R.needMoreTime(start(), { chunkId: 'b', minutes: 15 })
    expect(getChunk(s, 'b').estMin).toBe(45)
  })
  it('loggedMin stays equal to log after a mixed sequence', () => {
    let s = start()
    s = R.logChunkTime(s, { chunkId: 'a', minutes: 10, date: '2026-12-01' })
    s = R.logChunkTime(s, { chunkId: 'b', minutes: 5, date: '2026-12-01' })
    s = R.completeChunk(s, { chunkId: 'a', minutes: 20, date: '2026-12-02' })
    s = R.uncompleteChunk(s, { chunkId: 'a' })
    s = R.needMoreTime(s, { chunkId: 'a', minutes: 30 })
    s = R.pushChunk(s, { chunkId: 'b', today: '2026-12-02' })
    s = R.updateChunk(s, { taskId: 't1', chunkId: 'a', patch: { estMin: 100 } })
    expectInvariant(s)
    expect(getChunk(s, 'a').loggedMin).toBe(30)
  })
})

describe('homework', () => {
  const start = () => base({ courses: [course('c1', { dailyHomeworkMin: 40 })] })
  it('completeHomework logs and marks done, replacing a prior entry', () => {
    let s = R.completeHomework(start(), { courseId: 'c1', date: '2026-12-02', minutes: 30 })
    s = R.completeHomework(s, { courseId: 'c1', date: '2026-12-02', minutes: 45 })
    expect(s.homeworkDone).toEqual([{ date: '2026-12-02', courseId: 'c1', loggedMin: 45 }])
    expect(s.workLog).toEqual([{ date: '2026-12-02', minutes: 45, homeworkCourseId: 'c1' }])
  })
  it('undoHomework removes done and log', () => {
    let s = R.completeHomework(start(), { courseId: 'c1', date: '2026-12-02', minutes: 30 })
    s = R.undoHomework(s, { courseId: 'c1', date: '2026-12-02' })
    expect(s.homeworkDone).toEqual([])
    expect(s.workLog).toEqual([])
  })
  it('skipHomework records zero done and a manual push', () => {
    const s = R.skipHomework(start(), { courseId: 'c1', date: '2026-12-02' })
    expect(s.homeworkDone).toEqual([{ date: '2026-12-02', courseId: 'c1', loggedMin: 0 }])
    expect(s.workLog).toEqual([])
    expect(s.pushLog).toEqual([{ date: '2026-12-02', minutes: 40, homeworkCourseId: 'c1', reason: 'manual' }])
    const u = R.undoHomework(s, { courseId: 'c1', date: '2026-12-02' })
    expect(u.pushLog).toEqual([])
  })
})

describe('blocks', () => {
  // 2026-12-02 is a Wednesday (3)
  const weekly = () =>
    base({
      weeklyBlocks: [
        { id: 'w2', weekday: 3, start: '18:00', minutes: 60 },
        { id: 'w1', weekday: 3, start: '09:00', minutes: 60 },
        { id: 'w3', weekday: 4, start: '09:00', minutes: 60 },
      ],
    })

  it('editing an untouched day materialises weekly blocks with scheduler ids', () => {
    const s = R.addBlock(weekly(), { date: '2026-12-02', start: '12:00', minutes: 30, id: 'x' })
    expect(s.dayBlocks['2026-12-02'].map((b) => b.id)).toEqual(['w:w1:2026-12-02', 'x', 'w:w2:2026-12-02'])
    expect(s.dayBlocks['2026-12-02'][0]).toEqual({ id: 'w:w1:2026-12-02', date: '2026-12-02', start: '09:00', minutes: 60 })
    expect(s.dayBlocks['2026-12-03']).toBeUndefined()
  })
  it('removeBlock on a weekly-derived block materialises then removes', () => {
    const s = R.removeBlock(weekly(), { date: '2026-12-02', id: 'w:w1:2026-12-02' })
    expect(s.dayBlocks['2026-12-02'].map((b) => b.id)).toEqual(['w:w2:2026-12-02'])
  })
  it('removing the last block leaves an empty array (day stays overridden)', () => {
    let s = R.removeBlock(weekly(), { date: '2026-12-03', id: 'w:w3:2026-12-03' })
    expect(s.dayBlocks['2026-12-03']).toEqual([])
    s = R.resetDay(s, { date: '2026-12-03' })
    expect(s.dayBlocks['2026-12-03']).toBeUndefined()
  })
  it('updateBlock changes start and minutes', () => {
    const s = R.updateBlock(weekly(), { date: '2026-12-02', id: 'w:w2:2026-12-02', patch: { minutes: 90 } })
    expect(s.dayBlocks['2026-12-02'].find((b) => b.id === 'w:w2:2026-12-02')!.minutes).toBe(90)
  })
  it('rejects overlap on add and update (state unchanged)', () => {
    const s = weekly()
    expect(R.addBlock(s, { date: '2026-12-02', start: '09:30', minutes: 60 })).toBe(s)
    expect(R.updateBlock(s, { date: '2026-12-02', id: 'w:w1:2026-12-02', patch: { minutes: 600 } })).toBe(s)
    // touching edges is fine
    const ok = R.addBlock(s, { date: '2026-12-02', start: '10:00', minutes: 30 })
    expect(ok).not.toBe(s)
  })
  it('clamps blocks at 23:59', () => {
    const s = R.addBlock(base(), { date: '2026-12-02', start: '23:00', minutes: 120, id: 'a' })
    expect(s.dayBlocks['2026-12-02'][0].minutes).toBe(59)
  })
  it('resetDay returns to weekly defaults', () => {
    let s = R.addBlock(weekly(), { date: '2026-12-02', start: '12:00', minutes: 30 })
    s = R.resetDay(s, { date: '2026-12-02' })
    expect(s.dayBlocks['2026-12-02']).toBeUndefined()
  })
  it('weekly block add/update/remove with overlap rejection', () => {
    let s = R.addWeeklyBlock(base(), { weekday: 1, start: '10:00', minutes: 60, id: 'a' })
    expect(R.addWeeklyBlock(s, { weekday: 1, start: '10:30', minutes: 30 })).toBe(s)
    s = R.addWeeklyBlock(s, { weekday: 2, start: '10:30', minutes: 30, id: 'b' })
    s = R.updateWeeklyBlock(s, { id: 'a', patch: { minutes: 30 } })
    expect(s.weeklyBlocks.find((w) => w.id === 'a')!.minutes).toBe(30)
    s = R.removeWeeklyBlock(s, { id: 'a' })
    expect(s.weeklyBlocks.map((w) => w.id)).toEqual(['b'])
  })

  describe('quickAddTime', () => {
    it('extends the last block of a day', () => {
      const s = R.quickAddTime(weekly(), { date: '2026-12-02', minutes: 30, now: '2026-12-02T08:00' })
      const blocks = s.dayBlocks['2026-12-02']
      expect(blocks.at(-1)!.id).toBe('w:w2:2026-12-02')
      expect(blocks.at(-1)!.minutes).toBe(90)
      expect(blocks[0].minutes).toBe(60)
    })
    it('creates a 19:00 block on a future empty day', () => {
      const s = R.quickAddTime(base(), { date: '2026-12-05', minutes: 45, now: '2026-12-02T08:10' })
      expect(s.dayBlocks['2026-12-05']).toMatchObject([{ start: '19:00', minutes: 45, date: '2026-12-05' }])
    })
    it('for today starts at the next half hour after now', () => {
      let s = R.quickAddTime(base(), { date: '2026-12-02', minutes: 30, now: '2026-12-02T14:10' })
      expect(s.dayBlocks['2026-12-02'][0].start).toBe('14:30')
      s = R.quickAddTime(base(), { date: '2026-12-02', minutes: 30, now: '2026-12-02T14:30' })
      expect(s.dayBlocks['2026-12-02'][0].start).toBe('15:00')
    })
    it('caps so a block never passes 23:59', () => {
      let s = R.quickAddTime(base(), { date: '2026-12-02', minutes: 120, now: '2026-12-02T22:40' })
      expect(s.dayBlocks['2026-12-02'][0]).toMatchObject({ start: '23:00', minutes: 59 })
      s = R.quickAddTime(base(), { date: '2026-12-05', minutes: 600, now: '2026-12-02T08:00' })
      expect(s.dayBlocks['2026-12-05'][0].minutes).toBe(4 * 60 + 59)
    })
    it('returns the same state when the 23:59 cap leaves no room', () => {
      const s = base({ dayBlocks: { '2026-12-05': [{ id: 'x', date: '2026-12-05', start: '23:00', minutes: 59 }] } })
      expect(R.quickAddTime(s, { date: '2026-12-05', minutes: 30, now: '2026-12-02T08:00' })).toBe(s)
    })
    it('returns the same state, without materialising, for a weekly-only day ending at 23:59', () => {
      const s = base({ weeklyBlocks: [{ id: 'wz', weekday: 6, start: '23:00', minutes: 59 }] })
      const r = R.quickAddTime(s, { date: '2026-12-05', minutes: 30, now: '2026-12-02T08:00' })
      expect(r).toBe(s)
      expect('2026-12-05' in r.dayBlocks).toBe(false)
    })
  })
})

describe('import and calendars', () => {
  const cand = (extra: Partial<ImportCandidate> = {}): ImportCandidate => ({
    uid: 'u1', title: 'Essay', courseName: 'Econ', due: '2026-12-09T23:59', originalDue: '2026-12-09T23:59',
    kind: 'project', estMin: 180, include: true, ...extra,
  })
  it('creates tasks with chunks, course mapping and canvas source', () => {
    const s = R.confirmImport(base(), {
      candidates: [cand(), cand({ uid: 'u2', courseName: 'Bio', title: 'Quiz' })],
      courseMap: { Econ: 'c1', Bio: '' },
      today: '2026-12-02',
    })
    expect(s.tasks).toHaveLength(2)
    expect(s.tasks[0]).toMatchObject({ courseId: 'c1', source: { type: 'canvas', uid: 'u1' }, createdOn: '2026-12-02' })
    expect(s.tasks[0].chunks.reduce((a, c) => a + c.estMin, 0)).toBe(180)
    expect(s.tasks[1].courseId).toBeUndefined()
  })
  it('updates an existing task due/originalDue/kind only', () => {
    const t = task('t1', [chunk('a', 60, { loggedMin: 20, done: false })], { source: { type: 'canvas', uid: 'u1' } })
    let s = R.addTasks(base(), [t])
    s = R.logChunkTime(s, { chunkId: 'a', minutes: 20, date: '2026-12-01' })
    const after = R.confirmImport(s, {
      candidates: [cand({ existingTaskId: 't1', due: '2026-12-12T10:00', originalDue: '2026-12-12T10:00', kind: 'test', estMin: 999 })],
      courseMap: {}, today: '2026-12-02',
    })
    expect(after.tasks).toHaveLength(1)
    expect(after.tasks[0]).toMatchObject({ due: '2026-12-12T10:00', originalDue: '2026-12-12T10:00', kind: 'test' })
    expect(after.tasks[0].chunks).toEqual(s.tasks[0].chunks)
  })
  it('include=false adds uid to ignoredUids once', () => {
    const args = { candidates: [cand({ include: false })], courseMap: {}, today: '2026-12-02' }
    const s = R.confirmImport(R.confirmImport(base(), args), args)
    expect(s.ignoredUids).toEqual(['u1'])
    expect(s.tasks).toHaveLength(0)
  })
  it('setBusy replaces only that calendar; removeFeed drops its events', () => {
    const ev = (id: string, calendarId: string) => ({ id, start: '2026-12-02T10:00', end: '2026-12-02T11:00', calendarId })
    let s = R.addFeed(base(), { id: 'f1', kind: 'busy', label: 'Work' })
    s = R.addFeed(s, { id: 'f2', kind: 'busy', label: 'Gym' })
    s = R.setBusy(s, { calendarId: 'f1', events: [ev('a', 'f1'), ev('b', 'f1')] })
    s = R.setBusy(s, { calendarId: 'f2', events: [ev('c', 'f2')] })
    s = R.setBusy(s, { calendarId: 'f1', events: [ev('d', 'f1')] })
    expect(s.busy.map((e) => e.id).sort()).toEqual(['c', 'd'])
    s = R.updateFeed(s, { id: 'f1', patch: { label: 'Job' } })
    expect(s.feeds[0].label).toBe('Job')
    s = R.removeFeed(s, { id: 'f1' })
    expect(s.feeds.map((f) => f.id)).toEqual(['f2'])
    expect(s.busy.map((e) => e.id)).toEqual(['c'])
  })
})

describe('bulk dates', () => {
  it('shift then reset restores originalDue; shift is from current due', () => {
    let s = R.addTasks(base(), [task('t1'), task('t2')])
    s = R.shiftDue(s, { taskIds: ['t1'], amount: -2, unit: 'days' })
    expect(s.tasks[0].due).toBe('2026-12-12T09:00')
    s = R.shiftDue(s, { taskIds: ['t1'], amount: -1, unit: 'days' })
    expect(s.tasks[0].due).toBe('2026-12-13T09:00')
    expect(s.tasks[0].originalDue).toBe('2026-12-10T09:00')
    expect(s.tasks[1].due).toBe('2026-12-10T09:00')
    s = R.resetDue(s, { taskIds: ['t1'] })
    expect(s.tasks[0].due).toBe('2026-12-10T09:00')
  })
  it('applyEarlyRule moves an early-morning due to the evening before', () => {
    let s = R.addTasks(base(), [task('t1')])
    s = R.applyEarlyRule(s, { taskIds: ['t1'], rule: { enabled: true, cutoff: '10:00', moveTo: '21:00' } })
    expect(s.tasks[0].due).toBe('2026-12-09T21:00')
    expect(s.tasks[0].originalDue).toBe('2026-12-10T09:00')
  })
})

describe('settings and misc', () => {
  it('updateSettings deep-merges nested objects', () => {
    const s = R.updateSettings(base(), { theme: 'dark', reminders: { blockStart: false }, earlyDueRule: { enabled: true } })
    expect(s.settings.theme).toBe('dark')
    expect(s.settings.reminders).toEqual({ blockStart: false, fallingBehind: true })
    expect(s.settings.earlyDueRule).toEqual({ enabled: true, cutoff: '09:00', moveTo: '21:00' })
  })
  it('replaceAll and resetAll', () => {
    const other = { ...initialState(), ignoredUids: ['z'] }
    expect(R.replaceAll(base(), other)).toBe(other)
    const s = R.resetAll(base({ ignoredUids: ['x'] }))
    expect(s.ignoredUids).toEqual([])
  })
})

describe('revision 2: day and work reducers', () => {
  const two = () => base({ tasks: [task('t1', [chunk('a', 60), chunk('b', 30)])] })

  it('endDay sets endedDay and is a no-op when repeated; resumeDay clears it', () => {
    const s = R.endDay(base(), { date: '2026-12-02' })
    expect(s.endedDay).toBe('2026-12-02')
    expect(R.endDay(s, { date: '2026-12-02' })).toBe(s)
    const r = R.resumeDay(s)
    expect('endedDay' in r).toBe(false)
    expect(R.resumeDay(r)).toBe(r)
  })

  it('noHomework checks off with 0 min, no log, no push; works for earlier dates', () => {
    const s0 = base({ courses: [course('c1', { dailyHomeworkMin: 40 })] })
    const s = R.noHomework(s0, { courseId: 'c1', date: '2026-11-28' })
    expect(s.homeworkDone).toEqual([{ date: '2026-11-28', courseId: 'c1', loggedMin: 0 }])
    expect(s.workLog).toEqual([])
    expect(s.pushLog).toEqual([])
    const again = R.noHomework(s, { courseId: 'c1', date: '2026-11-28' })
    expect(again.homeworkDone).toHaveLength(1)
    expect(R.noHomework(s0, { courseId: 'nope', date: '2026-11-28' })).toBe(s0)
  })

  it('completeHomework works for an earlier date', () => {
    const s = R.completeHomework(base({ courses: [course('c1')] }), { courseId: 'c1', date: '2026-11-27', minutes: 25 })
    expect(s.homeworkDone).toEqual([{ date: '2026-11-27', courseId: 'c1', loggedMin: 25 }])
    expect(s.workLog).toEqual([{ date: '2026-11-27', minutes: 25, homeworkCourseId: 'c1' }])
  })

  it('removeTime shrinks the last block', () => {
    let s = R.addBlock(base(), { date: '2026-12-02', start: '09:00', minutes: 60, id: 'x' })
    s = R.addBlock(s, { date: '2026-12-02', start: '14:00', minutes: 90, id: 'y' })
    s = R.removeTime(s, { date: '2026-12-02', minutes: 30 })
    expect(s.dayBlocks['2026-12-02'].map((b) => [b.id, b.minutes])).toEqual([['x', 60], ['y', 60]])
  })
  it('removeTime removes the block when it reaches 0 and leaves the day as an empty override', () => {
    let s = R.addBlock(base(), { date: '2026-12-02', start: '09:00', minutes: 30, id: 'x' })
    s = R.removeTime(s, { date: '2026-12-02', minutes: 60 })
    expect(s.dayBlocks['2026-12-02']).toEqual([])
  })
  it('removeTime on a weekly-only day materialises the weekly block first', () => {
    const s0 = base({ weeklyBlocks: [{ id: 'w1', weekday: 3, start: '09:00', minutes: 60 }] }) // 2026-12-02 is a Wednesday
    const s = R.removeTime(s0, { date: '2026-12-02', minutes: 30 })
    expect(s.dayBlocks['2026-12-02']).toEqual([{ id: 'w:w1:2026-12-02', date: '2026-12-02', start: '09:00', minutes: 30 }])
    expect(s.weeklyBlocks).toEqual(s0.weeklyBlocks)
    expect(R.removeTime(base(), { date: '2026-12-02', minutes: 30 }).dayBlocks['2026-12-02']).toBeUndefined()
  })

  it('undoWork removes that date only, recomputes loggedMin and clears done on that date', () => {
    let s = R.logChunkTime(two(), { chunkId: 'a', minutes: 20, date: '2026-12-01' })
    s = R.completeChunk(s, { chunkId: 'a', date: '2026-12-02' })
    expect(getChunk(s, 'a').loggedMin).toBe(60)
    const u = R.undoWork(s, { date: '2026-12-02', chunkId: 'a' })
    expect(getChunk(u, 'a')).toMatchObject({ done: false, loggedMin: 20 })
    expect('doneOn' in getChunk(u, 'a')).toBe(false)
    expectInvariant(u)
    expect(u.workLog).toEqual([{ date: '2026-12-01', minutes: 20, chunkId: 'a' }])
  })
  it('undoWork keeps done when the chunk was finished on another date', () => {
    let s = R.completeChunk(two(), { chunkId: 'a', date: '2026-12-01' })
    s = R.logChunkTime(s, { chunkId: 'a', minutes: 5, date: '2026-12-02' })
    const u = R.undoWork(s, { date: '2026-12-02', chunkId: 'a' })
    expect(getChunk(u, 'a')).toMatchObject({ done: true, doneOn: '2026-12-01', loggedMin: 60 })
    expectInvariant(u)
  })
  it('undoWork removes a homework check-off', () => {
    let s = R.completeHomework(base({ courses: [course('c1')] }), { courseId: 'c1', date: '2026-12-02', minutes: 30 })
    s = R.undoWork(s, { date: '2026-12-02', homeworkCourseId: 'c1' })
    expect(s.homeworkDone).toEqual([])
    expect(s.workLog).toEqual([])
  })

  it('finishTask marks every unfinished chunk done without logging', () => {
    let s = R.completeChunk(two(), { chunkId: 'a', date: '2026-12-01' })
    const logLen = s.workLog.length
    s = R.finishTask(s, { taskId: 't1', date: '2026-12-02' })
    expect(getChunk(s, 'a').doneOn).toBe('2026-12-01')
    expect(getChunk(s, 'b')).toMatchObject({ done: true, doneOn: '2026-12-02', loggedMin: 0 })
    expect(s.workLog).toHaveLength(logLen)
    expectInvariant(s)
    expect(R.finishTask(s, { taskId: 't1', date: '2026-12-03' })).toBe(s)
    const u = two()
    expect(R.finishTask(u, { taskId: 'zz', date: '2026-12-02' })).toBe(u)
  })

  it('reopenTask un-finishes chunks with time left and keeps loggedMin consistent', () => {
    let s = R.completeChunk(two(), { chunkId: 'a', minutes: 25, date: '2026-12-02' }) // done early: 25 of 60
    s = R.finishTask(s, { taskId: 't1', date: '2026-12-02' })
    const r = R.reopenTask(s, { taskId: 't1' })
    expect(getChunk(r, 'a')).toMatchObject({ done: false, loggedMin: 25 })
    expect('doneOn' in getChunk(r, 'a')).toBe(false)
    expect(getChunk(r, 'b')).toMatchObject({ done: false })
    expectInvariant(r)
  })
  it('reopenTask with no time left reopens the last chunk with estMin = loggedMin + 15', () => {
    let s = R.completeChunk(two(), { chunkId: 'a', date: '2026-12-02' })
    s = R.completeChunk(s, { chunkId: 'b', date: '2026-12-02' })
    const r = R.reopenTask(s, { taskId: 't1' })
    expect(getChunk(r, 'a').done).toBe(true)
    expect(getChunk(r, 'b')).toMatchObject({ done: false, loggedMin: 30, estMin: 45 })
    expectInvariant(r)
    const open = two()
    expect(R.reopenTask(open, { taskId: 't1' })).toBe(open)
  })

  it('pushTask sets startOn to tomorrow and records once per day on the first unfinished chunk', () => {
    let s = R.completeChunk(two(), { chunkId: 'a', date: '2026-12-01' })
    s = R.pushTask(s, { taskId: 't1', today: '2026-12-02', minutes: 30 })
    s = R.pushTask(s, { taskId: 't1', today: '2026-12-02', minutes: 30 })
    expect(s.tasks[0].startOn).toBe('2026-12-03')
    expect(s.pushLog).toEqual([{ date: '2026-12-02', minutes: 30, chunkId: 'b', reason: 'manual' }])
    s = R.pushTask(s, { taskId: 't1', today: '2026-12-03', minutes: 20 })
    expect(s.tasks[0].startOn).toBe('2026-12-04')
    expect(s.pushLog).toHaveLength(2)
  })
  it('pushTask never moves startOn earlier and leaves due alone', () => {
    const s0 = base({ tasks: [task('t1', undefined, { startOn: '2026-12-09', due: '2026-12-03T09:00' })] })
    const s = R.pushTask(s0, { taskId: 't1', today: '2026-12-02', minutes: 15 })
    expect(s.tasks[0].startOn).toBe('2026-12-09')
    expect(s.tasks[0].due).toBe('2026-12-03T09:00')
    const done = R.finishTask(s0, { taskId: 't1', date: '2026-12-02' })
    expect(R.pushTask(done, { taskId: 't1', today: '2026-12-02', minutes: 15 })).toBe(done)
  })

  it('defaultMaxPerDay and confirmImport set maxPerDayMin on new tasks', () => {
    expect([defaultMaxPerDay('homework'), defaultMaxPerDay('project'), defaultMaxPerDay('test')]).toEqual([60, 90, 60])
    const c = (uid: string, kind: 'homework' | 'project' | 'test') => ({
      uid, title: uid, due: '2026-12-09T23:59', originalDue: '2026-12-09T23:59', kind, estMin: 60, include: true,
    })
    const s = R.confirmImport(base(), { candidates: [c('a', 'homework'), c('b', 'project'), c('c', 'test')], courseMap: {}, today: '2026-12-02' })
    expect(s.tasks.map((t) => t.maxPerDayMin)).toEqual([60, 90, 60])
  })
})

describe('addTasks default maxPerDayMin', () => {
  it('fills the default for manual tasks without a limit', () => {
    const s = R.addTasks(base(), [task('t1', [chunk('a')], { kind: 'test' }), task('t2', [chunk('b')], { kind: 'project' })])
    expect(s.tasks[0].maxPerDayMin).toBe(60)
    expect(s.tasks[1].maxPerDayMin).toBe(90)
  })
  it('keeps an explicit limit and leaves template tasks alone', () => {
    const s = R.addTasks(base(), [
      task('t1', [chunk('a')], { kind: 'test', maxPerDayMin: 45 }),
      task('t2', [chunk('b')], { kind: 'test', source: { type: 'template', templateId: 'x' } }),
    ])
    expect(s.tasks[0].maxPerDayMin).toBe(45)
    expect(s.tasks[1].maxPerDayMin).toBeUndefined()
  })
})

describe('immutability', () => {
  it('no reducer mutates a deep-frozen input', () => {
    const s = base({
      courses: [course('c1')],
      tasks: [task('t1', [chunk('a'), chunk('b')])],
      weeklyBlocks: [{ id: 'w1', weekday: 3, start: '09:00', minutes: 60 }],
    })
    const calls: (() => unknown)[] = [
      () => R.addCourse(s, course('c2')),
      () => R.updateCourse(s, { id: 'c1', patch: { name: 'x' } }),
      () => R.deleteCourse(s, { id: 'c1' }),
      () => R.addTasks(s, [task('t2')]),
      () => R.updateTask(s, { id: 't1', patch: { title: 'x' } }),
      () => R.deleteTask(s, { id: 't1' }),
      () => R.setTaskCut(s, { id: 't1', cut: true }),
      () => R.addChunk(s, { taskId: 't1', chunk: chunk('z') }),
      () => R.updateChunk(s, { taskId: 't1', chunkId: 'a', patch: { estMin: 5 } }),
      () => R.deleteChunk(s, { taskId: 't1', chunkId: 'a' }),
      () => R.reorderChunks(s, { taskId: 't1', chunkIds: ['b', 'a'] }),
      () => R.completeChunk(s, { chunkId: 'a', date: '2026-12-02' }),
      () => R.logChunkTime(s, { chunkId: 'a', minutes: 5, date: '2026-12-02' }),
      () => R.uncompleteChunk(deepFreeze(R.completeChunk(s, { chunkId: 'a', date: '2026-12-02' })), { chunkId: 'a' }),
      () => R.pushChunk(s, { chunkId: 'a', today: '2026-12-02' }),
      () => R.needMoreTime(s, { chunkId: 'a', minutes: 5 }),
      () => R.completeHomework(s, { courseId: 'c1', date: '2026-12-02', minutes: 20 }),
      () => R.undoHomework(s, { courseId: 'c1', date: '2026-12-02' }),
      () => R.skipHomework(s, { courseId: 'c1', date: '2026-12-02' }),
      () => R.addBlock(s, { date: '2026-12-02', start: '12:00', minutes: 30 }),
      () => R.updateBlock(s, { date: '2026-12-02', id: 'w:w1:2026-12-02', patch: { minutes: 30 } }),
      () => R.removeBlock(s, { date: '2026-12-02', id: 'w:w1:2026-12-02' }),
      () => R.resetDay(s, { date: '2026-12-02' }),
      () => R.quickAddTime(s, { date: '2026-12-02', minutes: 30, now: '2026-12-02T08:00' }),
      () => R.addWeeklyBlock(s, { weekday: 1, start: '10:00', minutes: 30 }),
      () => R.updateWeeklyBlock(s, { id: 'w1', patch: { minutes: 30 } }),
      () => R.removeWeeklyBlock(s, { id: 'w1' }),
      () => R.confirmImport(s, { candidates: [{ uid: 'u', title: 'T', due: '2026-12-09T23:59', originalDue: '2026-12-09T23:59', kind: 'homework', estMin: 30, include: true }], courseMap: {}, today: '2026-12-02' }),
      () => R.setBusy(s, { calendarId: 'f', events: [] }),
      () => R.addFeed(s, { id: 'f', kind: 'busy', label: 'x' }),
      () => R.updateFeed(s, { id: 'f', patch: {} }),
      () => R.removeFeed(s, { id: 'f' }),
      () => R.shiftDue(s, { taskIds: ['t1'], amount: 1, unit: 'days' }),
      () => R.applyEarlyRule(s, { taskIds: ['t1'], rule: { enabled: true, cutoff: '10:00', moveTo: '21:00' } }),
      () => R.resetDue(s, { taskIds: ['t1'] }),
      () => R.updateSettings(s, { reminders: { blockStart: false } }),
      () => R.endDay(s, { date: '2026-12-02' }),
      () => R.resumeDay(deepFreeze(R.endDay(s, { date: '2026-12-02' }))),
      () => R.noHomework(s, { courseId: 'c1', date: '2026-12-01' }),
      () => R.removeTime(s, { date: '2026-12-02', minutes: 30 }),
      () => R.undoWork(deepFreeze(R.completeChunk(s, { chunkId: 'a', date: '2026-12-02' })), { date: '2026-12-02', chunkId: 'a' }),
      () => R.finishTask(s, { taskId: 't1', date: '2026-12-02' }),
      () => R.reopenTask(deepFreeze(R.finishTask(s, { taskId: 't1', date: '2026-12-02' })), { taskId: 't1' }),
      () => R.pushTask(s, { taskId: 't1', today: '2026-12-02', minutes: 30 }),
      () => R.resetAll(s),
    ]
    expect(Object.keys(R).length).toBeGreaterThanOrEqual(45)
    for (const call of calls) expect(call).not.toThrow()
  })
})
