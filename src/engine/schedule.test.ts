import { describe, expect, it } from 'vitest'
import type { Allocation, AppState, Chunk, Course, DayPlan, ISODate, Task } from '../types'
import { initialState } from './initial'
import { blocksForDate, computeSchedule, dayHistory, pushedDaysInRow, rollover, uncheckedHomework } from './schedule'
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
      task('early', `${TODAY}T11:00`, [ch('e', 30)], { kind: 'test' }), // Revision 2: only tests are never placed late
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

  it('never places a piece shorter than 15 minutes', () => {
    const s = withBlocks(initialState(), TODAY, [
      ['08:00', 5],
      ['09:00', 60],
    ])
    s.tasks = [task('t', `${D1}T12:00`, [ch('c', 40)])]
    const d = day(computeSchedule(s, NOW), TODAY)
    expect(d.blocks[0].allocations).toEqual([])
    expect(summary(d)).toEqual(['c:40'])
  })

  it('S2: a remainder piece under 15 minutes is placed when it is the whole remainder of the chunk', () => {
    const s = withBlocks(initialState(), TODAY, [
      ['09:00', 55],
      ['13:00', 60],
    ])
    s.tasks = [task('t', `${D1}T12:00`, [ch('c', 60)])]
    expect(summary(day(computeSchedule(s, NOW), TODAY))).toEqual(['c:55', 'c:5'])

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
  it('is reported and never placed after the deadline (tests)', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    withBlocks(s, D1, [['09:00', 120]])
    s.tasks = [task('t', `${TODAY}T12:00`, [ch('c', 90)], { kind: 'test' })]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.t.shortfallMin).toBe(30)
    expect(sch.totalShortfallMin).toBe(30)
    expect(allocs(day(sch, D1))).toEqual([])
    expect(summary(day(sch, TODAY))).toEqual(['c:60'])
  })

  it('a homework task whose due time is already past is fully short but still scheduled late (Revision 2)', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    s.tasks = [task('t', `${addDays(TODAY, -1)}T12:00`, [ch('c', 30)])]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.t.shortfallMin).toBe(30)
    expect(sch.tasks.t.finishDate).toBe(TODAY)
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


// ---------- Revision 2 ----------

const clock = (d: DayPlan) => allocs(d).map((a) => `${a.chunkId ?? a.courseId}@${a.start}:${a.minutes}`)
const placedOn = (sch: ReturnType<typeof computeSchedule>, date: ISODate, chunkId: string) =>
  allocs(day(sch, date))
    .filter((a) => a.chunkId === chunkId)
    .reduce((sum, a) => sum + a.minutes, 0)

describe('S1: per-task day limit and start date', () => {
  it('S1 a 240m task with maxPerDayMin 60 and a 240m day places 120 on day one and leaves the rest free', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 240]])
    withBlocks(s, D1, [['09:00', 240]])
    s.tasks = [task('t', `${addDays(TODAY, 4)}T12:00`, [ch('c', 240)], { maxPerDayMin: 60 })]
    const sch = computeSchedule(s, NOW)
    expect(placedOn(sch, TODAY, 'c')).toBe(120)
    expect(day(sch, TODAY).freeMin).toBe(120)
    expect(placedOn(sch, D1, 'c')).toBe(120)
    expect(sch.tasks.t.shortfallMin).toBe(0)
    expect(sch.tasks.t.capLifted).toBe(false)
  })

  it('S1 two tasks share a day in priority order, each under its limit', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 300]])
    for (let i = 1; i <= 4; i++) withBlocks(s, addDays(TODAY, i), [['09:00', 300]])
    s.tasks = [
      task('b', `${addDays(TODAY, 3)}T12:00`, [ch('b1', 200)], { maxPerDayMin: 60 }),
      task('a', `${addDays(TODAY, 2)}T12:00`, [ch('a1', 200)], { maxPerDayMin: 90 }),
    ]
    const d = day(computeSchedule(s, NOW), TODAY)
    // pass 1: a 90, b 60; pass 2: a 90, b 60
    expect(summary(d)).toEqual(['a1:90', 'b1:60', 'a1:90', 'b1:60'])
  })

  it('S1 startOn keeps every chunk of the task off earlier days', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    withBlocks(s, D1, [['09:00', 60]])
    s.tasks = [task('t', `${D2}T12:00`, [ch('c', 30)], { startOn: D1 })]
    const sch = computeSchedule(s, NOW)
    expect(allocs(day(sch, TODAY))).toEqual([])
    expect(summary(day(sch, D1))).toEqual(['c:30'])
  })

  it('S1 a later chunk with an earlier notBefore waits for the earlier chunk', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 120]])
    withBlocks(s, D1, [['09:00', 120]])
    s.tasks = [task('t', `${D2}T12:00`, [ch('c1', 30, { notBefore: D1 }), ch('c2', 30)])]
    const sch = computeSchedule(s, NOW)
    expect(allocs(day(sch, TODAY))).toEqual([])
    expect(summary(day(sch, D1))).toEqual(['c1:30', 'c2:30'])
  })

  it('S1 a done earlier chunk does not gate later chunks', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 120]])
    s.tasks = [task('t', `${D2}T12:00`, [ch('c1', 30, { notBefore: D1, done: true, doneOn: TODAY }), ch('c2', 30)])]
    expect(summary(day(computeSchedule(s, NOW), TODAY))).toEqual(['c2:30'])
  })

  it('S1 a task with no maxPerDayMin takes all it can on the first day', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 240]])
    s.tasks = [task('t', `${addDays(TODAY, 4)}T12:00`, [ch('c', 200)])]
    expect(placedOn(computeSchedule(s, NOW), TODAY, 'c')).toBe(200)
  })

  it('S1 a later chunk is never placed before an unplaced earlier chunk', () => {
    const a = withBlocks(initialState(), TODAY, [['08:00', 10], ['09:00', 60]])
    a.tasks = [task('t', `${D1}T23:00`, [ch('c1', 40), ch('c2', 10)])]
    const sa = computeSchedule(a, NOW)
    expect(summary(day(sa, TODAY))).toEqual(['c1:40', 'c2:10'])
    const starts = allocs(day(sa, TODAY)).map((x) => x.start)
    expect(starts).toEqual(['09:00', '09:40'])

    const b = withBlocks(initialState(), TODAY, [['08:00', 10]])
    withBlocks(b, D1, [['09:00', 60]])
    b.tasks = [task('t', `${D1}T23:00`, [ch('c1', 40), ch('c2', 10)])]
    const sb = computeSchedule(b, NOW)
    expect(allocs(day(sb, TODAY))).toEqual([])
    expect(summary(day(sb, D1))).toEqual(['c1:40', 'c2:10'])
  })

  it('S4 maxPerDayMin 0 means no limit, so a shortfall does not report capLifted', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 30]])
    s.tasks = [task('t', `${D1}T12:00`, [ch('c', 60)], { maxPerDayMin: 0 })]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.t.shortfallMin).toBeGreaterThan(0)
    expect(sch.tasks.t.capLifted).toBe(false)
  })
})

describe('S2: day by day, two passes, 15 minute pieces', () => {
  it('S2 pass 2 of an earlier task comes before nothing: a lower task gets free time only after pass 1 of everyone', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 150]])
    withBlocks(s, D1, [['09:00', 150]])
    s.tasks = [
      task('a', `${D1}T12:00`, [ch('a1', 200)], { maxPerDayMin: 60 }),
      task('b', `${D2}T12:00`, [ch('b1', 100)], { maxPerDayMin: 60 }),
    ]
    expect(summary(day(computeSchedule(s, NOW), TODAY))).toEqual(['a1:60', 'b1:60', 'a1:30'])
  })

  it('S2 consecutive pieces of one chunk in the same block are merged into one allocation', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 240]])
    withBlocks(s, D1, [['09:00', 240]])
    s.tasks = [task('t', `${addDays(TODAY, 4)}T12:00`, [ch('c', 240)], { maxPerDayMin: 60 })]
    const a = allocs(day(computeSchedule(s, NOW), TODAY))
    expect(a.length).toBe(1)
    expect(a[0].minutes).toBe(120)
    expect(a[0].partial).toBe(true)
  })

  it('S2 slack stays at the end: work is front-loaded onto the first days', () => {
    const s = initialState()
    for (let i = 0; i < 4; i++) withBlocks(s, addDays(TODAY, i), [['09:00', 120]])
    s.tasks = [task('t', `${addDays(TODAY, 3)}T23:00`, [ch('c', 180)], { maxPerDayMin: 60 })]
    const sch = computeSchedule(s, NOW)
    expect([0, 1, 2, 3].map((i) => placedOn(sch, addDays(TODAY, i), 'c'))).toEqual([120, 60, 0, 0])
  })

  it('S2 a piece under 15 minutes is skipped in a small block when more remains', () => {
    const s = withBlocks(initialState(), TODAY, [
      ['08:00', 14],
      ['09:00', 60],
    ])
    s.tasks = [task('t', `${D1}T12:00`, [ch('c', 40)])]
    const d = day(computeSchedule(s, NOW), TODAY)
    expect(d.blocks[0].allocations).toEqual([])
    expect(summary(d)).toEqual(['c:40'])
  })

  it('S2 a 15 minute piece is allowed', () => {
    const s = withBlocks(initialState(), TODAY, [
      ['08:00', 15],
      ['09:00', 60],
    ])
    s.tasks = [task('t', `${D1}T12:00`, [ch('c', 40)])]
    expect(summary(day(computeSchedule(s, NOW), TODAY))).toEqual(['c:15', 'c:25'])
  })

  it('S2 a piece under 15 is placed when it is the whole remainder allowed by the day limit', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    withBlocks(s, D1, [['09:00', 60]])
    s.tasks = [task('t', `${D1}T12:00`, [ch('c', 40)], { maxPerDayMin: 10 })]
    const sch = computeSchedule(s, NOW)
    expect(placedOn(sch, TODAY, 'c')).toBe(20)
  })

  it('S2 unfinished work left after pass 2 stays on the next day', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 300]])
    withBlocks(s, D1, [['09:00', 300]])
    withBlocks(s, D2, [['09:00', 300]])
    s.tasks = [task('t', `${addDays(TODAY, 5)}T12:00`, [ch('c', 300)], { maxPerDayMin: 60 })]
    const sch = computeSchedule(s, NOW)
    expect(placedOn(sch, TODAY, 'c')).toBe(120)
    expect(placedOn(sch, D1, 'c')).toBe(120)
    expect(placedOn(sch, D2, 'c')).toBe(60)
  })
})

describe('S3: late work and passed tests', () => {
  it('S3 project work that cannot fit before its deadline is placed late, flagged, and counted', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    withBlocks(s, D1, [['09:00', 120]])
    s.tasks = [task('p', `${TODAY}T10:00`, [ch('c', 90)], { kind: 'project' })]
    // today's block ends 10:00 = due, so 60 is on time; the rest falls on D1 after the deadline
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.p.lateMin).toBe(30)
    expect(sch.tasks.p.shortfallMin).toBe(30)
    expect(allocs(day(sch, TODAY))[0].late).toBeUndefined()
    const lateAlloc = allocs(day(sch, D1))[0]
    expect(lateAlloc.late).toBe(true)
    expect(lateAlloc.minutes).toBe(30)
    expect(sch.totalShortfallMin).toBe(30)
  })

  it('S3 shortfall adds minutes that fit nowhere in the horizon to late minutes', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    s.tasks = [task('h', `${TODAY}T09:30`, [ch('c', 100)])]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.h.lateMin).toBe(60)
    expect(sch.tasks.h.shortfallMin).toBe(100)
  })

  it('S3 an overdue project is first in line today and flagged overdue', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    s.tasks = [
      task('new', `${D1}T12:00`, [ch('n', 45)]),
      task('old', `${addDays(TODAY, -2)}T12:00`, [ch('o', 45)], { kind: 'project' }),
    ]
    const sch = computeSchedule(s, NOW)
    expect(summary(day(sch, TODAY))).toEqual(['o:45', 'n:15'])
    expect(allocs(day(sch, TODAY))[0].late).toBe(true)
    expect(sch.tasks.old.overdue).toBe(true)
    expect(sch.tasks.new.overdue).toBe(false)
  })

  it('S3 test prep is never placed after its deadline and the rest is shortfall', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    withBlocks(s, D1, [['09:00', 240]])
    s.tasks = [task('t', `${D1}T09:00`, [ch('c', 150)], { kind: 'test' })]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.t.lateMin).toBe(0)
    expect(sch.tasks.t.shortfallMin).toBe(90)
    expect(allocs(day(sch, D1))).toEqual([])
  })

  it('S3 a test whose time has passed is passed: unscheduled, no shortfall, no horizon, no totals', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    s.tasks = [task('t', `${TODAY}T07:00`, [ch('c', 150)], { kind: 'test' })]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.t.passed).toBe(true)
    expect(sch.tasks.t.shortfallMin).toBe(0)
    expect(sch.tasks.t.overdue).toBe(false)
    expect(allocs(day(sch, TODAY))).toEqual([])
    expect(sch.totalShortfallMin).toBe(0)
    expect(sch.lastDeadline).toBeUndefined()
    expect(sch.totalFreeMin).toBe(0)
  })

  it('S3 a passed test far in the past does not stretch the horizon and a future test is not passed', () => {
    const s = initialState()
    s.tasks = [
      task('old', `${addDays(TODAY, -3)}T09:00`, [ch('o', 30)], { kind: 'test' }),
      task('fut', `${D2}T09:00`, [ch('f', 30)], { kind: 'test' }),
    ]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.old.passed).toBe(true)
    expect(sch.tasks.fut.passed).toBe(false)
    expect(sch.lastDeadline).toBe(D2)
  })
})

describe('S4: lift the limit before reporting a shortfall', () => {
  it('S4 lifts the limit only for the task that needs it and sets capLifted', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 240]])
    withBlocks(s, D1, [['09:00', 60]])
    withBlocks(s, D2, [['09:00', 60]])
    withBlocks(s, addDays(TODAY, 3), [['09:00', 60]])
    s.tasks = [
      task('tight', `${D1}T10:00`, [ch('t1', 300)], { maxPerDayMin: 60 }),
      task('easy', `${addDays(TODAY, 5)}T12:00`, [ch('e1', 120)], { maxPerDayMin: 60 }),
    ]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.tight.capLifted).toBe(true)
    expect(sch.tasks.tight.shortfallMin).toBe(0)
    expect(sch.tasks.easy.capLifted).toBe(false)
    expect(placedOn(sch, TODAY, 't1')).toBe(240)
    expect(placedOn(sch, TODAY, 'e1')).toBe(0)
  })

  it('S4 a task that fits under its cap is not lifted', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 240]])
    s.tasks = [task('t', `${D1}T12:00`, [ch('c', 100)], { maxPerDayMin: 60 })]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.t.capLifted).toBe(false)
    expect(placedOn(sch, TODAY, 'c')).toBe(100)
  })

  it('S4 a task with no limit is never marked lifted even when short', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 30]])
    s.tasks = [task('t', `${TODAY}T10:00`, [ch('c', 90)], { kind: 'test' })]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.t.shortfallMin).toBe(60)
    expect(sch.tasks.t.capLifted).toBe(false)
  })

  it('S4 stays lifted and short when even no limit does not help', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    s.tasks = [task('t', `${TODAY}T10:00`, [ch('c', 200)], { kind: 'test', maxPerDayMin: 30 })]
    const sch = computeSchedule(s, NOW)
    expect(sch.tasks.t.capLifted).toBe(true)
    expect(sch.tasks.t.shortfallMin).toBe(140)
  })
})

describe('S5: ended day', () => {
  function ended(): AppState {
    const s = withBlocks(initialState(), TODAY, [['09:00', 120]])
    withBlocks(s, D1, [['09:00', 120]])
    s.courses = [course('A', 30)]
    s.tasks = [task('t', `${D2}T12:00`, [ch('c', 60)])]
    s.endedDay = TODAY
    return s
  }

  it('S5 today has usableMin 0, no allocations, no homework, no overflow, and ended = true', () => {
    const d = day(computeSchedule(ended(), NOW), TODAY)
    expect(d.ended).toBe(true)
    expect(d.blocks.map((b) => b.usableMin)).toEqual([0])
    expect(allocs(d)).toEqual([])
    expect(d.homeworkOverflowMin).toBe(0)
    expect(d.freeMin).toBe(0)
    expect(d.plannedMin).toBe(0)
  })

  it('S5 everything re-plans onto later days', () => {
    const sch = computeSchedule(ended(), NOW)
    expect(summary(day(sch, D1))).toEqual(['A:30', 'c:60'])
    expect(sch.behindClockMin).toBe(0)
  })

  it('S5 endedDay for another date is ignored', () => {
    const s = ended()
    s.endedDay = addDays(TODAY, -1)
    const d = day(computeSchedule(s, NOW), TODAY)
    expect(d.ended).toBeUndefined()
    expect(summary(d)).toEqual(['A:30', 'c:60'])
  })

  it('S5 rollover ignores endedDay so what was left counts as pushed', () => {
    const YESTERDAY = addDays(TODAY, -1)
    const s = withBlocks(initialState(), YESTERDAY, [['09:00', 120]])
    s.courses = [course('A', 30, [weekdayOf(YESTERDAY)])]
    s.tasks = [task('t', `${addDays(TODAY, 5)}T12:00`, [ch('c', 45)])]
    s.endedDay = YESTERDAY
    s.lastRolloverDate = YESTERDAY
    const out = rollover(s, TODAY)
    expect(out.pushLog).toEqual([
      { date: YESTERDAY, minutes: 45, chunkId: 'c', reason: 'rollover' },
      { date: YESTERDAY, minutes: 30, homeworkCourseId: 'A', reason: 'rollover' },
    ])
  })
})

describe('S6: clock layout and behindClockMin', () => {
  it('S6 allocations are laid end to end from the block start, homework first', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 120]])
    s.courses = [course('A', 30)]
    s.tasks = [task('t', `${D1}T12:00`, [ch('c1', 20), ch('c2', 40)])]
    expect(clock(day(computeSchedule(s, NOW), TODAY))).toEqual(['A@09:00:30', 'c1@09:30:20', 'c2@09:50:40'])
  })

  it('S6 a piece that spans a busy gap starts before it and the next starts after it', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 120]])
    s.busy = [{ id: 'b', start: `${TODAY}T09:30`, end: `${TODAY}T10:00`, calendarId: 'c' }]
    s.tasks = [task('t', `${D1}T12:00`, [ch('c1', 40), ch('c2', 20)])]
    // free: 09:00-09:30 and 10:00-11:30. c1 uses 30 + 10 (ends 10:10), c2 starts 10:10
    expect(clock(day(computeSchedule(s, NOW), TODAY))).toEqual(['c1@09:00:40', 'c2@10:10:20'])
  })

  it('S6 the first logged minutes of the day are already used up', () => {
    const s = withBlocks(initialState(), TODAY, [
      ['09:00', 60],
      ['13:00', 60],
    ])
    s.workLog = [{ date: TODAY, minutes: 70, chunkId: 'x' }]
    s.tasks = [task('t', `${D1}T12:00`, [ch('c', 30)])]
    expect(clock(day(computeSchedule(s, NOW), TODAY))).toEqual(['c@13:10:30'])
  })

  it('S6 logged minutes skip busy time too', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 120]])
    s.busy = [{ id: 'b', start: `${TODAY}T09:30`, end: `${TODAY}T10:00`, calendarId: 'c' }]
    s.workLog = [{ date: TODAY, minutes: 40, chunkId: 'x' }]
    s.tasks = [task('t', `${D1}T12:00`, [ch('c', 30)])]
    // free: 09:00-09:30 (30) + 10:00-11:30; 40 logged leaves 10:10 onward
    expect(clock(day(computeSchedule(s, NOW), TODAY))).toEqual(['c@10:10:30'])
  })

  it('S6 behindClockMin counts today allocations that already ended by now', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 120]])
    s.tasks = [task('t', `${D1}T12:00`, [ch('c1', 30), ch('c2', 30), ch('c3', 30)])]
    expect(computeSchedule(s, '2026-12-02T09:59').behindClockMin).toBe(30)
    expect(computeSchedule(s, '2026-12-02T10:00').behindClockMin).toBe(60)
    expect(computeSchedule(s, '2026-12-02T08:00').behindClockMin).toBe(0)
    expect(computeSchedule(s, '2026-12-02T23:00').behindClockMin).toBe(90)
  })

  it('S6 behindClockMin ignores other days and is 0 on an ended day', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 60]])
    withBlocks(s, D1, [['09:00', 60]])
    s.tasks = [task('t', `${D2}T12:00`, [ch('c', 90)])]
    expect(computeSchedule(s, '2026-12-02T23:00').behindClockMin).toBe(60)
    s.endedDay = TODAY
    expect(computeSchedule(s, '2026-12-02T23:00').behindClockMin).toBe(0)
  })
})

describe('S7: totals', () => {
  it('S7 pushedLast3DaysMin counts today-2 through today only', () => {
    const s = initialState()
    const e = (date: string, minutes: number) => ({ date, minutes, reason: 'manual' as const })
    s.pushLog = [e(addDays(TODAY, -3), 1000), e(addDays(TODAY, -2), 10), e(addDays(TODAY, -1), 20), e(TODAY, 40), e(D1, 5000)]
    const sch = computeSchedule(s, NOW)
    expect(sch.pushedLast3DaysMin).toBe(70)
    expect(sch.pushedThisWeekMin).toBe(1070)
  })

  it('S7 lastDeadline is the latest due among unfinished, un-cut, un-passed tasks', () => {
    const s = initialState()
    s.tasks = [
      task('a', `${addDays(TODAY, 3)}T12:00`, [ch('a1', 30)]),
      task('cut', `${addDays(TODAY, 9)}T12:00`, [ch('x', 30)], { cut: true }),
      task('done', `${addDays(TODAY, 8)}T12:00`, [ch('y', 30, { done: true })]),
      task('pass', `${addDays(TODAY, 0)}T07:00`, [ch('z', 30)], { kind: 'test' }),
    ]
    expect(computeSchedule(s, NOW).lastDeadline).toBe(addDays(TODAY, 3))
  })

  it('S7 totalFreeMin sums freeMin from today through lastDeadline', () => {
    const s = initialState()
    withBlocks(s, TODAY, [['09:00', 100]])
    withBlocks(s, D1, [['09:00', 100]])
    withBlocks(s, D2, [['09:00', 100]])
    withBlocks(s, addDays(TODAY, 3), [['09:00', 100]])
    s.tasks = [task('t', `${D2}T23:00`, [ch('c', 70)])]
    const sch = computeSchedule(s, NOW)
    expect(sch.lastDeadline).toBe(D2)
    expect(sch.totalFreeMin).toBe(300 - 70)
  })

  it('S7 totalFreeMin ignores free blocks that end after the last deadline time', () => {
    const s = initialState()
    withBlocks(s, D2, [['16:00', 120]])
    s.tasks = [task('t', `${D2}T09:00`, [ch('c', 30)])]
    const sch = computeSchedule(s, NOW)
    expect(sch.lastDeadline).toBe(D2)
    expect(sch.totalFreeMin).toBe(0)
  })

  it('S7 totalFreeMin is 0 with nothing left to do', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 100]])
    const sch = computeSchedule(s, NOW)
    expect(sch.lastDeadline).toBeUndefined()
    expect(sch.totalFreeMin).toBe(0)
  })
})

describe('S8: helpers', () => {
  const Y = addDays(TODAY, -1)
  const roll = (date: string, courseId: string, minutes = 30) => ({
    date,
    minutes,
    homeworkCourseId: courseId,
    reason: 'rollover' as const,
  })

  it('uncheckedHomework lists rollover homework from the last 7 days, newest first', () => {
    const s = initialState()
    s.courses = [course('A', 30), course('B', 20)]
    s.pushLog = [
      roll(addDays(TODAY, -3), 'A'),
      roll(Y, 'B', 20),
      roll(addDays(TODAY, -7), 'A'),
      roll(addDays(TODAY, -8), 'A'),
      roll(TODAY, 'A'),
    ]
    expect(uncheckedHomework(s, TODAY)).toEqual([
      { date: Y, courseId: 'B', minutes: 20 },
      { date: addDays(TODAY, -3), courseId: 'A', minutes: 30 },
      { date: addDays(TODAY, -7), courseId: 'A', minutes: 30 },
    ])
  })

  it('uncheckedHomework drops checked-off, deleted-course, manual and chunk entries', () => {
    const s = initialState()
    s.courses = [course('A', 30)]
    s.pushLog = [
      roll(Y, 'A'),
      roll(addDays(TODAY, -2), 'A'),
      roll(addDays(TODAY, -3), 'gone'),
      { date: addDays(TODAY, -4), minutes: 30, homeworkCourseId: 'A', reason: 'manual' },
      { date: addDays(TODAY, -5), minutes: 30, chunkId: 'c', reason: 'rollover' },
    ]
    s.homeworkDone = [{ date: Y, courseId: 'A', loggedMin: 0 }]
    expect(uncheckedHomework(s, TODAY)).toEqual([{ date: addDays(TODAY, -2), courseId: 'A', minutes: 30 }])
  })

  it('dayHistory has one entry per past date with logs, newest first, with taskId looked up', () => {
    const s = initialState()
    s.tasks = [task('t', `${D2}T12:00`, [ch('c', 60)])]
    s.workLog = [
      { date: Y, minutes: 20, chunkId: 'c' },
      { date: Y, minutes: 10, homeworkCourseId: 'A' },
      { date: addDays(TODAY, -3), minutes: 15, chunkId: 'c' },
      { date: TODAY, minutes: 99, chunkId: 'c' },
    ]
    s.pushLog = [
      { date: Y, minutes: 30, chunkId: 'c', reason: 'rollover' },
      { date: Y, minutes: 25, chunkId: 'deleted', reason: 'manual' },
      { date: addDays(TODAY, -5), minutes: 40, homeworkCourseId: 'A', reason: 'rollover' },
    ]
    const h = dayHistory(s, TODAY)
    expect(h.map((x) => x.date)).toEqual([Y, addDays(TODAY, -3), addDays(TODAY, -5)])
    expect(h[0]).toEqual({
      date: Y,
      doneMin: 30,
      pushedMin: 55,
      plannedMin: 85,
      pushed: [
        { taskId: 't', chunkId: 'c', minutes: 30 },
        { chunkId: 'deleted', minutes: 25 },
      ],
    })
    expect(h[1]).toEqual({ date: addDays(TODAY, -3), doneMin: 15, pushedMin: 0, plannedMin: 15, pushed: [] })
    expect(h[2].pushed).toEqual([{ homeworkCourseId: 'A', minutes: 40 }])
  })

  it('dayHistory is empty with no logs', () => {
    expect(dayHistory(initialState(), TODAY)).toEqual([])
  })

  it('pushedDaysInRow counts consecutive days ending yesterday, manual or rollover', () => {
    const s = initialState()
    s.tasks = [task('t', `${D2}T12:00`, [ch('c1', 60), ch('c2', 60)]), task('o', `${D2}T12:00`, [ch('oc', 60)])]
    s.pushLog = [
      { date: Y, minutes: 10, chunkId: 'c1', reason: 'rollover' },
      { date: addDays(TODAY, -2), minutes: 10, chunkId: 'c2', reason: 'manual' },
      { date: addDays(TODAY, -3), minutes: 10, chunkId: 'c1', reason: 'rollover' },
      { date: addDays(TODAY, -5), minutes: 10, chunkId: 'c1', reason: 'rollover' },
      { date: addDays(TODAY, -2), minutes: 10, chunkId: 'oc', reason: 'rollover' },
    ]
    expect(pushedDaysInRow(s, 't', TODAY)).toBe(3)
    expect(pushedDaysInRow(s, 'o', TODAY)).toBe(0)
  })

  it('pushedDaysInRow is 0 when yesterday has no push, today does not count, and unknown task is 0', () => {
    const s = initialState()
    s.tasks = [task('t', `${D2}T12:00`, [ch('c', 60)])]
    s.pushLog = [
      { date: TODAY, minutes: 10, chunkId: 'c', reason: 'manual' },
      { date: addDays(TODAY, -2), minutes: 10, chunkId: 'c', reason: 'manual' },
    ]
    expect(pushedDaysInRow(s, 't', TODAY)).toBe(0)
    expect(pushedDaysInRow(s, 'nope', TODAY)).toBe(0)
  })
})

describe('Revision 2 purity', () => {
  it('is deterministic and does not mutate a frozen input with Revision 2 fields', () => {
    const s = withBlocks(initialState(), TODAY, [['09:00', 120]])
    s.endedDay = D1
    s.tasks = [task('t', `${D2}T12:00`, [ch('c', 100)], { maxPerDayMin: 30, startOn: TODAY })]
    const snapshot = JSON.stringify(s)
    deepFreeze(s)
    expect(JSON.stringify(computeSchedule(s, NOW))).toBe(JSON.stringify(computeSchedule(s, NOW)))
    expect(JSON.stringify(s)).toBe(snapshot)
  })
})
