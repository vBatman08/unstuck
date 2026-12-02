import { describe, expect, it } from 'vitest'
import type { Allocation, AppState, Chunk, Course, DayPlan, ISODate, Task } from '../types'
import { initialState } from './initial'
import { blocksForDate, computeSchedule, rollover } from './schedule'
import { addDays, weekdayOf } from './time'

// 2026-12-02 is a Wednesday.
const TODAY = '2026-12-02'
const NOW = '2026-12-02T08:00'
const D1 = addDays(TODAY, 1)
const D2 = addDays(TODAY, 2)

function withBlocks(s: AppState, date: ISODate, list: Array<[string, number]>): AppState {
  s.dayBlocks[date] = list.map(([start, minutes]) => ({ id: `${date}-${start}`, date, start, minutes }))
  return s
}
const ch = (id: string, estMin: number, extra: Partial<Chunk> = {}): Chunk => ({
  id,
  title: id,
  estMin,
  loggedMin: 0,
  done: false,
  ...extra,
})
const task = (id: string, due: string, chunks: Chunk[], extra: Partial<Task> = {}): Task => ({
  id,
  title: id,
  kind: 'homework',
  due,
  originalDue: due,
  chunks,
  source: { type: 'manual' },
  createdOn: '2026-11-01',
  ...extra,
})
const course = (id: string, dailyHomeworkMin: number, homeworkDays = [0, 1, 2, 3, 4, 5, 6]): Course => ({
  id,
  name: id,
  color: 0,
  dailyHomeworkMin,
  homeworkDays,
})
const day = (s: ReturnType<typeof computeSchedule>, date: ISODate): DayPlan => {
  const d = s.days.find((x) => x.date === date)
  if (!d) throw new Error('no day ' + date)
  return d
}
const allocs = (d: DayPlan): Allocation[] => d.blocks.flatMap((b) => b.allocations)
const summary = (d: DayPlan) => allocs(d).map((a) => `${a.chunkId ?? a.courseId}:${a.minutes}`)

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.values(o as object).forEach(deepFreeze)
    Object.freeze(o)
  }
  return o
}

describe('rule 1: blocks for a day', () => {
  it('uses weekly blocks for the weekday, with id w:<id>:<date>', () => {
    const s = initialState()
    s.weeklyBlocks = [
      { id: 'b', weekday: weekdayOf(TODAY), start: '19:00', minutes: 30 },
      { id: 'a', weekday: weekdayOf(TODAY), start: '09:00', minutes: 60 },
      { id: 'c', weekday: (weekdayOf(TODAY) + 1) % 7, start: '10:00', minutes: 60 },
    ]
    const blocks = blocksForDate(s, TODAY)
    expect(blocks.map((b) => b.id)).toEqual([`w:a:${TODAY}`, `w:b:${TODAY}`])
    expect(blocks[0]).toEqual({ id: `w:a:${TODAY}`, date: TODAY, start: '09:00', minutes: 60 })
  })

  it('per-day blocks replace weekly blocks and are sorted by start', () => {
    const s = initialState()
    s.weeklyBlocks = [{ id: 'w', weekday: weekdayOf(TODAY), start: '09:00', minutes: 60 }]
    withBlocks(s, TODAY, [
      ['18:00', 30],
      ['07:00', 20],
    ])
    expect(blocksForDate(s, TODAY).map((b) => b.start)).toEqual(['07:00', '18:00'])
  })

  it('an empty per-day array overrides weekly blocks', () => {
    const s = initialState()
    s.weeklyBlocks = [{ id: 'w', weekday: weekdayOf(TODAY), start: '09:00', minutes: 60 }]
    s.dayBlocks[TODAY] = []
    expect(blocksForDate(s, TODAY)).toEqual([])
    expect(blocksForDate(s, addDays(TODAY, 7)).length).toBe(1)
  })
})

describe('rule 2: usable minutes', () => {
  it('two overlapping busy events are merged before subtracting', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 120]])
    s.busy = [
      { id: '1', start: `${TODAY}T09:30`, end: `${TODAY}T10:00`, calendarId: 'c' },
      { id: '2', start: `${TODAY}T09:45`, end: `${TODAY}T10:30`, calendarId: 'c' },
    ]
    const pb = day(computeSchedule(s, NOW), TODAY).blocks[0]
    expect(pb.busyOverlapMin).toBe(60)
    expect(pb.usableMin).toBe(60)
  })

  it('rule 2: busy time after midnight reduces a block that crosses midnight', () => {
    const s = withBlocks(initialState(), TODAY, [['23:00', 120]])
    s.busy = [{ id: 'm', start: `${D1}T00:00`, end: `${D1}T01:00`, calendarId: 'c' }]
    const pb = day(computeSchedule(s, '2026-12-02T08:00'), TODAY).blocks[0]
    expect(pb.busyOverlapMin).toBe(60)
    expect(pb.usableMin).toBe(60)
  })

  it('busy time outside the block does not reduce it', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    s.busy = [{ id: '1', start: `${TODAY}T10:00`, end: `${TODAY}T11:00`, calendarId: 'c' }]
    const pb = day(computeSchedule(s, NOW), TODAY).blocks[0]
    expect(pb.busyOverlapMin).toBe(0)
    expect(pb.usableMin).toBe(60)
  })

  it('minutes logged today are eaten from the earliest block first', () => {
    const s = withBlocks(initialState(), TODAY, [
      ['09:00', 60],
      ['13:00', 60],
    ])
    withBlocks(s, D1, [['09:00', 60]])
    s.workLog = [
      { date: TODAY, minutes: 50, chunkId: 'x' },
      { date: TODAY, minutes: 40, homeworkCourseId: 'c' },
      { date: addDays(TODAY, -1), minutes: 500, chunkId: 'x' },
    ]
    const sch = computeSchedule(s, NOW)
    expect(day(sch, TODAY).blocks.map((b) => b.usableMin)).toEqual([0, 30])
    expect(day(sch, D1).blocks[0].usableMin).toBe(60)
  })

  it('a block that already passed today keeps its full length', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    const pb = day(computeSchedule(s, '2026-12-02T20:30'), TODAY).blocks[0]
    expect(pb.usableMin).toBe(60)
  })
})

describe('rule 3: horizon', () => {
  it('is at least 7 days', () => {
    expect(computeSchedule(initialState(), NOW).days.length).toBe(7)
    const s = initialState()
    s.tasks = [task('t', `${D2}T12:00`, [ch('c', 30)])]
    expect(computeSchedule(s, NOW).days.length).toBe(7)
  })

  it('runs through the latest due date of unfinished tasks', () => {
    const s = initialState()
    s.tasks = [
      task('a', `${addDays(TODAY, 10)}T12:00`, [ch('c', 30)]),
      task('b', `${addDays(TODAY, 20)}T12:00`, [ch('d', 30, { done: true })]),
    ]
    const sch = computeSchedule(s, NOW)
    expect(sch.days.length).toBe(11)
    expect(sch.days[0].date).toBe(TODAY)
    expect(sch.days[10].date).toBe(addDays(TODAY, 10))
  })

  it('is at most 120 days', () => {
    const s = initialState()
    s.tasks = [task('a', `${addDays(TODAY, 400)}T12:00`, [ch('c', 30)])]
    expect(computeSchedule(s, NOW).days.length).toBe(120)
  })
})

describe('rule 4: daily homework goes first', () => {
  it('reserves in course order, earliest blocks first, and reports overflow', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 90]])
    s.courses = [course('A', 60), course('B', 60)]
    s.tasks = [task('t', `${D2}T12:00`, [ch('c', 30)])]
    const d = day(computeSchedule(s, NOW), TODAY)
    expect(summary(d)).toEqual(['A:60', 'B:30'])
    expect(d.homeworkOverflowMin).toBe(30)
    expect(d.freeMin).toBe(0)
  })

  it("rule 4: homework minutes logged today reduce today's reservation", () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    s.courses = [course('A', 60)]
    s.workLog = [{ date: TODAY, minutes: 30, homeworkCourseId: 'A' }]
    const d = day(computeSchedule(s, NOW), TODAY)
    expect(summary(d)).toEqual(['A:30'])
    expect(d.homeworkOverflowMin).toBe(0)
  })

  it('only applies on the course homework days', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 90]])
    s.courses = [course('A', 60, [(weekdayOf(TODAY) + 1) % 7])]
    const d = day(computeSchedule(s, NOW), TODAY)
    expect(allocs(d)).toEqual([])
    expect(d.freeMin).toBe(90)
  })

  it('a checked-off course frees its time for task work', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 90]])
    s.courses = [course('A', 60), course('B', 60)]
    s.homeworkDone = [{ date: TODAY, courseId: 'A', loggedMin: 20 }]
    s.tasks = [task('t', `${D2}T12:00`, [ch('c', 30)])]
    const d = day(computeSchedule(s, NOW), TODAY)
    expect(summary(d)).toEqual(['B:60', 'c:30'])
    expect(d.homeworkOverflowMin).toBe(0)
  })
})

describe('rule 5: ordering', () => {
  it('soonest deadline goes first', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 120]])
    s.tasks = [
      task('late', `${addDays(TODAY, 4)}T12:00`, [ch('late1', 30)]),
      task('soon', `${D1}T12:00`, [ch('soon1', 30)]),
    ]
    expect(summary(day(computeSchedule(s, NOW), TODAY))).toEqual(['soon1:30', 'late1:30'])
  })

  it('ties break by kind (test, project, homework) then title, and chunks keep array order', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 240]])
    const due = `${D2}T12:00`
    s.tasks = [
      task('hwB', due, [ch('hwB1', 10)], { title: 'B', kind: 'homework' }),
      task('hwA', due, [ch('hwA2', 10), ch('hwA1', 10)], { title: 'A', kind: 'homework' }),
      task('proj', due, [ch('proj1', 10)], { title: 'Z', kind: 'project' }),
      task('test', due, [ch('test1', 10)], { title: 'Z', kind: 'test' }),
    ]
    expect(summary(day(computeSchedule(s, NOW), TODAY))).toEqual([
      'test1:10',
      'proj1:10',
      'hwA2:10',
      'hwA1:10',
      'hwB1:10',
    ])
  })

  it('removing a block re-sorts so the soonest deadline still goes first', () => {
    const s = withBlocks(initialState(), TODAY, [
      ['09:00', 60],
      ['13:00', 60],
    ])
    s.tasks = [
      task('later', `${addDays(TODAY, 5)}T12:00`, [ch('l', 60)]),
      task('soon', `${D1}T10:00`, [ch('s', 60)]),
    ]
    let sch = computeSchedule(s, NOW)
    expect(sch.tasks.soon.shortfallMin).toBe(0)
    expect(sch.tasks.later.shortfallMin).toBe(0)

    s.dayBlocks[TODAY] = s.dayBlocks[TODAY].slice(1)
    sch = computeSchedule(s, NOW)
    expect(summary(day(sch, TODAY))).toEqual(['s:60'])
    expect(sch.tasks.soon.shortfallMin).toBe(0)
    expect(sch.tasks.later.shortfallMin).toBe(60)
  })
})

describe('rule 6: eligibility and splitting', () => {
  it('a block ending after the due time is skipped for that task but used by a later task', () => {
    const s = withBlocks(initialState(), TODAY, [['10:00', 120]]) // ends 12:00
    s.tasks = [
      task('early', `${TODAY}T11:00`, [ch('e', 30)]),
      task('next', `${D1}T12:00`, [ch('n', 30)]),
    ]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.early.shortfallMin).toBe(30)
    expect(summary(day(sch, TODAY))).toEqual(['n:30'])
  })

  it('a block ending exactly at the due time is eligible', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 120]]) // ends 11:00
    s.tasks = [task('t', `${TODAY}T11:00`, [ch('c', 60)])]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.t.shortfallMin).toBe(0)
    expect(summary(day(sch, TODAY))).toEqual(['c:60'])
  })

  it('notBefore keeps a chunk off earlier days', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    withBlocks(s, D1, [['09:00', 60]])
    s.tasks = [task('t', `${D2}T12:00`, [ch('c', 30, { notBefore: D1 })])]
    const sch = computeSchedule(s, NOW)
    expect(allocs(day(sch, TODAY))).toEqual([])
    expect(summary(day(sch, D1))).toEqual(['c:30'])
  })

  it('splits a chunk across blocks and marks pieces partial', () => {
    const s = withBlocks(initialState(), TODAY, [
      ['09:00', 30],
      ['13:00', 60],
    ])
    s.tasks = [task('t', `${D1}T12:00`, [ch('c', 70)])]
    const d = day(computeSchedule(s, NOW), TODAY)
    expect(summary(d)).toEqual(['c:30', 'c:40'])
    expect(allocs(d).every((a) => a.partial)).toBe(true)
  })

  it('never places a piece shorter than 10 minutes', () => {
    const s = withBlocks(initialState(), TODAY, [
      ['08:00', 5],
      ['09:00', 60],
    ])
    s.tasks = [task('t', `${D1}T12:00`, [ch('c', 40)])]
    const d = day(computeSchedule(s, NOW), TODAY)
    expect(d.blocks[0].allocations).toEqual([])
    expect(summary(d)).toEqual(['c:40'])
  })

  it('never leaves a remainder shorter than 10 minutes unless it is the whole chunk', () => {
    const s = withBlocks(initialState(), TODAY, [
      ['09:00', 55],
      ['13:00', 60],
    ])
    s.tasks = [task('t', `${D1}T12:00`, [ch('c', 60)])]
    expect(summary(day(computeSchedule(s, NOW), TODAY))).toEqual(['c:50', 'c:10'])

    const s2 = withBlocks(initialState(), TODAY, [
      ['09:00', 10],
      ['13:00', 60],
    ])
    s2.tasks = [task('t', `${D1}T12:00`, [ch('c', 15)])]
    expect(summary(day(computeSchedule(s2, NOW), TODAY))).toEqual(['c:15'])
    expect(day(computeSchedule(s2, NOW), TODAY).blocks[0].allocations).toEqual([])
  })

  it('a whole remainder under 10 minutes is placed', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 5]])
    s.tasks = [task('t', `${D1}T12:00`, [ch('c', 5)])]
    expect(summary(day(computeSchedule(s, NOW), TODAY))).toEqual(['c:5'])
  })

  it('a chunk fully logged but not done counts as 5 minutes', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    s.tasks = [task('t', `${D1}T12:00`, [ch('c', 30, { loggedMin: 30 }), ch('d', 30, { loggedMin: 45 })])]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.t.remainingMin).toBe(10)
    expect(summary(day(sch, TODAY))).toEqual(['c:5', 'd:5'])
  })

  it('partially logged chunks only need the rest', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 120]])
    s.tasks = [task('t', `${D1}T12:00`, [ch('c', 60, { loggedMin: 25 })])]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.t.remainingMin).toBe(35)
    expect(summary(day(sch, TODAY))).toEqual(['c:35'])
  })
})

describe('rule 7: shortfall', () => {
  it('is reported and never placed after the deadline', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    withBlocks(s, D1, [['09:00', 120]])
    s.tasks = [task('t', `${TODAY}T12:00`, [ch('c', 90)])]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.t.shortfallMin).toBe(30)
    expect(sch.totalShortfallMin).toBe(30)
    expect(allocs(day(sch, D1))).toEqual([])
    expect(summary(day(sch, TODAY))).toEqual(['c:60'])
  })

  it('a task whose due time is already past is fully short', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    s.tasks = [task('t', `${addDays(TODAY, -1)}T12:00`, [ch('c', 30)])]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.t.shortfallMin).toBe(30)
    expect(sch.tasks.t.finishDate).toBeUndefined()
  })

  it('cut tasks are ignored: no allocations, no shortfall, no horizon', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    s.tasks = [task('t', `${addDays(TODAY, 30)}T12:00`, [ch('c', 300)], { cut: true })]
    const sch = computeSchedule(s, NOW)
    expect(allocs(day(sch, TODAY))).toEqual([])
    expect(sch.totalShortfallMin).toBe(0)
    expect(sch.days.length).toBe(7)
    expect(sch.tasks.t.remainingMin).toBe(0)
    expect(sch.tasks.t.shortfallMin).toBe(0)
  })
})

describe('rule 8: slackMin and bufferDays', () => {
  it('slackMin is eligible usable minutes minus work due at or before the task', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 120]])
    s.tasks = [
      task('a', `${D1}T09:00`, [ch('a1', 45)]),
      task('b', `${D2}T09:00`, [ch('b1', 30)]),
    ]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.a.slackMin).toBe(75)
    expect(sch.tasks.b.slackMin).toBe(45)
  })

  it('slackMin is floored at 0 and is measured after homework', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 120]])
    s.courses = [course('A', 30)]
    s.tasks = [
      task('big', `${D1}T09:00`, [ch('x', 200)]),
      task('small', `${D2}T09:00`, [ch('y', 60)]),
    ]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.big.slackMin).toBe(0)
    expect(sch.tasks.small.slackMin).toBe(0)

    const s2 = withBlocks(initialState(), TODAY, [['09:00', 120]])
    s2.courses = [course('A', 30)]
    s2.tasks = [task('t', `${D1}T09:00`, [ch('x', 20)])]
    expect(computeSchedule(s2, NOW).tasks.t.slackMin).toBe(70)
  })

  it('bufferDays is calendar days from finishDate to the due date', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    withBlocks(s, D2, [['09:00', 60]])
    s.tasks = [
      task('a', `${addDays(TODAY, 5)}T12:00`, [ch('a1', 30)]),
      task('b', `${addDays(TODAY, 6)}T12:00`, [ch('b1', 60)]),
      task('c', `${D2}T12:00`, [ch('c1', 10, { done: true })]),
    ]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.a.finishDate).toBe(TODAY)
    expect(sch.tasks.a.bufferDays).toBe(5)
    expect(sch.tasks.b.finishDate).toBe(D2)
    expect(sch.tasks.b.bufferDays).toBe(4)
    expect(sch.tasks.c.done).toBe(true)
    expect(sch.tasks.c.finishDate).toBeUndefined()
    expect(sch.tasks.c.bufferDays).toBeUndefined()
  })

  it('bufferDays is 0 when the work finishes on the due day', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    s.tasks = [task('t', `${TODAY}T23:00`, [ch('c', 30)])]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.t.bufferDays).toBe(0)
    expect(sch.tasks.t.minutesToDue).toBe(15 * 60)
  })
})

describe('rule 9: pushedThisWeekMin window', () => {
  it('counts today-6 through today and nothing outside', () => {
    const s = initialState()
    const e = (date: string, minutes: number) => ({ date, minutes, reason: 'manual' as const })
    s.pushLog = [
      e(addDays(TODAY, -7), 1000),
      e(addDays(TODAY, -6), 10),
      e(addDays(TODAY, -3), 20),
      e(TODAY, 40),
      e(D1, 2000),
    ]
    expect(computeSchedule(s, NOW).pushedThisWeekMin).toBe(70)
  })
})

describe('purity', () => {
  it('is deterministic and never mutates its input', () => {
    const s = withBlocks(initialState(), TODAY, [
      ['09:00', 60],
      ['13:00', 60],
    ])
    s.courses = [course('A', 30)]
    s.busy = [{ id: 'b', start: `${TODAY}T09:30`, end: `${TODAY}T10:00`, calendarId: 'c' }]
    s.tasks = [task('t', `${D2}T12:00`, [ch('c', 100)])]
    s.lastRolloverDate = addDays(TODAY, -2)
    const snapshot = JSON.stringify(s)
    deepFreeze(s)
    const a = computeSchedule(s, NOW)
    const b = computeSchedule(s, NOW)
    expect(JSON.stringify(a)).toBe(JSON.stringify(b))
    rollover(s, TODAY)
    expect(JSON.stringify(s)).toBe(snapshot)
  })

  it('handles 200 tasks over 120 days quickly', () => {
    const s = initialState()
    s.weeklyBlocks = [0, 1, 2, 3, 4, 5, 6].flatMap((weekday) => [
      { id: `m${weekday}`, weekday, start: '09:00', minutes: 120 },
      { id: `e${weekday}`, weekday, start: '19:00', minutes: 120 },
    ])
    s.courses = [course('A', 30), course('B', 30)]
    for (let i = 0; i < 200; i++) {
      s.tasks.push(
        task(`t${i}`, `${addDays(TODAY, 1 + (i % 119))}T12:00`, [ch(`t${i}a`, 30), ch(`t${i}b`, 45)], {
          title: `Task ${i}`,
        }),
      )
    }
    const t0 = Date.now()
    const sch = computeSchedule(s, NOW)
    expect(Date.now() - t0).toBeLessThan(5000)
    expect(sch.days.length).toBe(120)
  })
})

describe('rollover', () => {
  const YESTERDAY = addDays(TODAY, -1)

  function rolled(): AppState {
    const s = withBlocks(initialState(), YESTERDAY, [['09:00', 120]])
    s.courses = [
      course('A', 30, [weekdayOf(YESTERDAY)]),
      course('B', 20, [weekdayOf(YESTERDAY)]),
    ]
    s.homeworkDone = [{ date: YESTERDAY, courseId: 'B', loggedMin: 20 }]
    s.tasks = [
      task('t', `${addDays(TODAY, 5)}T12:00`, [ch('c1', 45), ch('c2', 30, { done: true, doneOn: YESTERDAY })]),
    ]
    s.lastRolloverDate = YESTERDAY
    return s
  }

  it('adds entries for unfinished chunk allocations and unchecked homework, and sets lastRolloverDate', () => {
    const out = rollover(rolled(), TODAY)
    expect(out.lastRolloverDate).toBe(TODAY)
    expect(out.pushLog).toEqual([
      { date: YESTERDAY, minutes: 45, chunkId: 'c1', reason: 'rollover' },
      { date: YESTERDAY, minutes: 30, homeworkCourseId: 'A', reason: 'rollover' },
    ])
  })

  it('does not push work that was logged that day', () => {
    const s = rolled()
    s.workLog = [{ date: YESTERDAY, minutes: 45, chunkId: 'c1' }]
    s.tasks[0].chunks[0].loggedMin = 45
    s.tasks[0].chunks[0].done = true
    s.tasks[0].chunks[0].doneOn = YESTERDAY
    const out = rollover(s, TODAY)
    expect(out.pushLog.map((p) => p.chunkId ?? p.homeworkCourseId)).toEqual(['A'])
  })

  it('is idempotent for the same today', () => {
    const once = rollover(rolled(), TODAY)
    const twice = rollover(once, TODAY)
    expect(twice).toEqual(once)
    expect(twice.pushLog.length).toBe(2)
  })

  it('processes every missed day', () => {
    const s = withBlocks(initialState(), addDays(TODAY, -2), [['09:00', 60]])
    withBlocks(s, YESTERDAY, [['09:00', 60]])
    s.tasks = [task('t', `${addDays(TODAY, 5)}T12:00`, [ch('c', 100)])]
    s.lastRolloverDate = addDays(TODAY, -2)
    const out = rollover(s, TODAY)
    expect(out.pushLog.map((p) => [p.date, p.minutes])).toEqual([
      [addDays(TODAY, -2), 60],
      [YESTERDAY, 60],
    ])
  })

  it('does nothing but set the date when lastRolloverDate is undefined', () => {
    const s = rolled()
    s.lastRolloverDate = undefined
    const out = rollover(s, TODAY)
    expect(out.lastRolloverDate).toBe(TODAY)
    expect(out.pushLog).toEqual([])
    expect(out.tasks).toEqual(s.tasks)
  })

  it('returns the state unchanged when already rolled over today', () => {
    const s = rolled()
    s.lastRolloverDate = TODAY
    expect(rollover(s, TODAY)).toBe(s)
  })
})
