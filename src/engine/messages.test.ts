import { describe, expect, it } from 'vitest'
import type {
  Allocation,
  AppState,
  Chunk,
  CoachMessage,
  DayPlan,
  ISODate,
  ISODateTime,
  PlannedBlock,
  Schedule,
  Task,
  TaskKind,
  TaskStatus,
} from '../types'
import { buildMessages, buildReminders, shouldShowSupportAsk } from './messages'
import { initialState } from './initial'
import { addDays, minutesBetween } from './time'

// 2026-11-30 is a Monday.
const TODAY: ISODate = '2026-11-30'
const NOW: ISODateTime = '2026-11-30T08:00'

interface Scenario {
  state: AppState
  schedule: Schedule
  now: ISODateTime
}

// ---------- fixture helpers ----------

function chunk(id: string, estMin = 60, over: Partial<Chunk> = {}): Chunk {
  return { id, title: 'main', estMin, loggedMin: 0, done: false, ...over }
}

function task(
  id: string,
  title: string,
  due: ISODateTime,
  o: { kind?: TaskKind; chunks?: Chunk[]; groupId?: string; cut?: boolean } = {},
): Task {
  return {
    id,
    title,
    kind: o.kind ?? 'homework',
    due,
    originalDue: due,
    chunks: o.chunks ?? [chunk(`${id}-c1`)],
    source: { type: o.groupId ? 'template' : 'manual', groupId: o.groupId },
    cut: o.cut,
    createdOn: '2026-11-01',
  }
}

function status(t: Task, o: Partial<TaskStatus> = {}, now: ISODateTime = NOW): TaskStatus {
  const minutesToDue = o.minutesToDue ?? minutesBetween(now, t.due)
  const remainingMin = o.remainingMin ?? 60
  const base: TaskStatus = {
    taskId: t.id,
    remainingMin,
    shortfallMin: 0,
    lateMin: 0,
    // Like the scheduler: a homework/project past its due time with work left is overdue; a test past due has passed.
    overdue: t.kind !== 'test' && minutesToDue <= 0 && remainingMin > 0,
    passed: t.kind === 'test' && minutesToDue <= 0,
    capLifted: false,
    slackMin: 120,
    finishDate: undefined,
    bufferDays: undefined,
    minutesToDue,
    done: false,
  }
  return { ...base, ...o }
}

function alloc(taskId: string, chunkId: string, minutes: number, start = '09:00'): Allocation {
  return { kind: 'chunk', taskId, chunkId, minutes, partial: false, start }
}

function pblock(id: string, date: ISODate, start: string, minutes: number, allocations: Allocation[] = []): PlannedBlock {
  const used = allocations.reduce((s, a) => s + a.minutes, 0)
  return {
    block: { id, date, start, minutes },
    usableMin: minutes,
    busyOverlapMin: 0,
    allocations,
    freeMin: minutes - used,
  }
}

function plan(
  date: ISODate,
  o: { blocks?: PlannedBlock[]; planned?: number; overflow?: number; ended?: boolean } = {},
): DayPlan {
  const blocks = o.blocks ?? []
  const planned = o.planned ?? blocks.reduce((s, b) => s + b.allocations.reduce((x, a) => x + a.minutes, 0), 0)
  return {
    date,
    blocks,
    plannedMin: planned,
    freeMin: blocks.reduce((s, b) => s + b.freeMin, 0),
    homeworkOverflowMin: o.overflow ?? 0,
    ...(o.ended ? { ended: true } : {}),
  }
}

/** Eight days from TODAY; `overrides` replaces specific dates. */
function days(overrides: DayPlan[] = []): DayPlan[] {
  const list: DayPlan[] = []
  for (let i = 0; i < 8; i++) {
    const date = addDays(TODAY, i)
    list.push(overrides.find((d) => d.date === date) ?? plan(date))
  }
  return list
}

function scenario(
  tasks: Task[],
  statuses: Record<string, Partial<TaskStatus>>,
  o: {
    days?: DayPlan[]
    /** Sets pushedThisWeekMin, and pushedLast3DaysMin unless `pushed3` is given. */
    pushed?: number
    pushed3?: number
    now?: ISODateTime
    /** Free minutes from today through the last deadline. Default 600 (plenty). */
    free?: number
    behind?: number
    edit?: (s: AppState) => void
  } = {},
): Scenario {
  const now = o.now ?? NOW
  const state = initialState()
  state.tasks = tasks
  o.edit?.(state)
  const map: Record<string, TaskStatus> = {}
  for (const t of tasks) map[t.id] = status(t, statuses[t.id] ?? {}, now)
  const live = tasks.filter((t) => !t.cut && !map[t.id].done && !map[t.id].passed)
  const lastDue = live.map((t) => t.due.slice(0, 10)).sort().pop()
  const schedule: Schedule = {
    today: now.slice(0, 10),
    days: o.days ?? days(),
    tasks: map,
    pushedThisWeekMin: o.pushed ?? 0,
    pushedLast3DaysMin: o.pushed3 ?? o.pushed ?? 0,
    totalShortfallMin: Object.values(map).reduce((s, x) => s + x.shortfallMin, 0),
    totalFreeMin: lastDue === undefined ? 0 : (o.free ?? 600),
    lastDeadline: lastDue,
    behindClockMin: o.behind ?? 0,
  }
  return { state, schedule, now }
}

const msgs = (s: Scenario): CoachMessage[] => buildMessages(s.state, s.schedule, s.now)
const byId = (list: CoachMessage[], id: string): CoachMessage | undefined => list.find((m) => m.id === id)

// ---------- scenarios reused by the sweep ----------

const calc = () => task('calc', 'Calc final review', '2026-12-03T09:00', { kind: 'test' })

const unfit = (shortfall = 90, t = calc()): Scenario => scenario([t], { calc: { shortfallMin: shortfall, remainingMin: 120, slackMin: 0 } })

const pushedScenario = (): Scenario => {
  const t = task('calc', 'Calc review', '2026-12-03T09:00', { kind: 'test' })
  return scenario([t], { calc: { bufferDays: 1 } }, {
    pushed: 240,
    days: days([plan('2026-12-01', { planned: 90 }), plan('2026-12-02', { planned: 30 })]),
  })
}

const tightScenario = (): Scenario => {
  const t = task('bio', 'Bio lab report', '2026-12-02T17:00')
  return scenario([t], { bio: { slackMin: 20 } })
}

const hwOverflowScenario = (): Scenario => scenario([], {}, { days: days([plan(TODAY, { overflow: 40 })]) })

const aheadScenario = (): Scenario => {
  const t = task('econ', 'Econ essay', '2026-12-10T23:00', { chunks: [chunk('econ-c1')] })
  return scenario([t], { econ: { bufferDays: 3, remainingMin: 60 } }, {
    edit: (s) => s.workLog.push({ date: TODAY, minutes: 30, chunkId: 'econ-c1' }),
  })
}

const dayDoneScenario = (): Scenario =>
  scenario([], {}, {
    edit: (s) => {
      s.workLog.push({ date: TODAY, minutes: 90, chunkId: 'x' }, { date: TODAY, minutes: 45, homeworkCourseId: 'c' })
    },
  })

const noBlocksScenario = (): Scenario => {
  const t = task('essay', 'Essay', '2026-12-09T17:00')
  return scenario([t], { essay: { remainingMin: 90 } })
}

const blocksNoWorkScenario = (): Scenario => {
  const t = task('essay', 'Essay', '2026-12-09T17:00')
  return scenario([t], { essay: { remainingMin: 90 } }, {
    days: days([plan(TODAY, { blocks: [pblock('b1', TODAY, '15:00', 60)] })]),
  })
}

const remindersScenario = (now: ISODateTime = NOW, edit?: (s: AppState) => void): Scenario => {
  const econ = task('econ', 'Econ essay', '2026-12-10T23:00', {
    chunks: [chunk('econ-c1', 45, { title: 'outline' }), chunk('econ-c2', 60, { title: 'draft' })],
  })
  const day0 = plan(TODAY, {
    blocks: [
      pblock('b1', TODAY, '07:00', 60, [alloc('econ', 'econ-c1', 45)]),
      pblock('b2', TODAY, '15:00', 60, [alloc('econ', 'econ-c1', 45)]),
    ],
  })
  const day1 = plan('2026-12-01', {
    blocks: [
      pblock('b3', '2026-12-01', '09:00', 60, [alloc('econ', 'econ-c2', 60)]),
      pblock('b4', '2026-12-01', '11:00', 60),
    ],
  })
  const day2 = plan('2026-12-02', { blocks: [pblock('b5', '2026-12-02', '09:00', 60, [alloc('econ', 'econ-c2', 60)])] })
  return scenario([econ], { econ: {} }, { now, days: days([day0, day1, day2]), edit })
}

function allScenarios(): Scenario[] {
  return [
    unfit(),
    unfit(40),
    overdueScenario(),
    pushedTodayScenario(),
    scenario([task('c', 'Chem set', '2026-11-30T17:00')], { c: { shortfallMin: 30 } }),
    pushedScenario(),
    tightScenario(),
    hwOverflowScenario(),
    aheadScenario(),
    dayDoneScenario(),
    noBlocksScenario(),
    blocksNoWorkScenario(),
    remindersScenario(),
    capScenario(),
    ...newRuleScenarios(),
  ]
}

function newRuleScenarios(): Scenario[] {
  const proj = task('proj', 'Econ project', '2026-12-03T09:00', { kind: 'project' })
  const econ = task('econ', 'Econ draft', '2026-12-18T17:00', { chunks: [chunk('econ-c1'), chunk('econ-c2')] })
  const pushLog = (st: AppState) => {
    st.pushLog.push(
      { date: '2026-11-29', minutes: 30, chunkId: 'econ-c1', reason: 'rollover' },
      { date: '2026-11-28', minutes: 30, chunkId: 'econ-c1', reason: 'manual' },
    )
    st.courses = [{ id: 'c1', name: 'Physics', color: 0, dailyHomeworkMin: 30, homeworkDays: [0, 1, 2, 3, 4, 5, 6] }]
    st.pushLog.push({ date: '2026-11-29', minutes: 30, homeworkCourseId: 'c1', reason: 'rollover' })
  }
  return [
    scenario([proj], { proj: { shortfallMin: 90, lateMin: 60, remainingMin: 120 } }),
    scenario([econ], { econ: { bufferDays: 5 } }, { pushed: 75, free: 200 }),
    scenario([econ], { econ: { bufferDays: 5 } }, { pushed: 200, free: 200 }),
    scenario([econ], { econ: {} }, { behind: 45, free: 70, edit: pushLog }),
    scenario([econ], { econ: { bufferDays: 5 } }, { free: 200 }),
    scenario([econ], { econ: {} }, { days: days([plan(TODAY, { ended: true })]) }),
    scenario([task('oldt', 'Old quiz', '2026-11-28T09:00', { kind: 'test' })], {}, { pushed: 100 }),
  ]
}

function overdueScenario(): Scenario {
  return scenario([task('old', 'Old lab', '2026-11-28T17:00')], { old: { shortfallMin: 60, remainingMin: 60 } })
}

function pushedTodayScenario(): Scenario {
  const t = task('paper', 'Paper', '2026-12-01T09:00')
  return scenario([t], { paper: { bufferDays: 1 } }, { pushed: 200 })
}

function capScenario(): Scenario {
  const a = task('a', 'Alpha paper', '2026-12-04T17:00')
  const b = task('b', 'Beta quiz', '2026-12-03T09:00', { kind: 'test' })
  const c = task('c', 'Calc review', '2026-12-03T09:00', { kind: 'test' })
  const d = task('d', 'Bio lab report', '2026-12-02T17:00')
  const e = task('e', 'Econ essay', '2026-12-10T23:00', { chunks: [chunk('e-c1')] })
  return scenario(
    [a, b, c, d, e],
    {
      a: { shortfallMin: 30 },
      b: { shortfallMin: 30 },
      c: { bufferDays: 1 },
      d: { slackMin: 10 },
      e: { bufferDays: 3 },
    },
    { pushed: 180, pushed3: 100, edit: (s) => s.workLog.push({ date: TODAY, minutes: 20, chunkId: 'e-c1' }) },
  )
}

// ---------- messages ----------

describe('unfit', () => {
  it('says exactly what is short and what to do', () => {
    const m = byId(msgs(unfit()), 'unfit:calc')!
    expect(m.level).toBe('critical')
    expect(m.text).toBe(
      "Calc final review doesn't fit before Thu 9:00am. You're 1h 30m short. Add 1h 30m by Wed or cut something.",
    )
    expect(m.actions).toEqual([
      { type: 'addTime', date: '2026-12-02', minutes: 90, label: 'Add 1h 30m on Wed' },
      { type: 'openCutList', label: 'Choose what to cut' },
    ])
  })

  it('rounds the added time up to 30 minutes', () => {
    const m = byId(msgs(unfit(40)), 'unfit:calc')!
    expect(m.text).toBe("Calc final review doesn't fit before Thu 9:00am. You're 40m short. Add 1h by Wed or cut something.")
    expect(m.actions[0]).toMatchObject({ type: 'addTime', minutes: 60 })
    expect(byId(msgs(unfit(10)), 'unfit:calc')!.actions[0]).toMatchObject({ minutes: 30 })
    expect(byId(msgs(unfit(61)), 'unfit:calc')!.actions[0]).toMatchObject({ minutes: 90 })
  })

  it('uses today when the deadline is today or tomorrow, never a past day', () => {
    const same = scenario([task('c', 'Chem set', '2026-11-30T17:00')], { c: { shortfallMin: 30 } })
    const m1 = byId(msgs(same), 'unfit:c')!
    expect(m1.text).toBe('Chem set runs 30m past its Mon 5:00pm deadline. Add 30m today or cut something.')
    expect(m1.actions[0]).toEqual({ type: 'addTime', date: TODAY, minutes: 30, label: 'Add 30m today' })

    const next = scenario([task('c', 'Chem set', '2026-12-01T09:00')], { c: { shortfallMin: 30 } })
    expect(byId(msgs(next), 'unfit:c')!.actions[0]).toMatchObject({ date: TODAY })

    const later = scenario([task('c', 'Chem set', '2026-12-02T09:00')], { c: { shortfallMin: 30 } })
    expect(byId(msgs(later), 'unfit:c')!.actions[0]).toMatchObject({ date: '2026-12-01', label: 'Add 30m tomorrow' })
  })

  it('offers no addTime fix for an overdue task', () => {
    const m = byId(msgs(overdueScenario()), 'unfit:old')!
    expect(m.level).toBe('critical')
    expect(m.text).toBe("Old lab was due Sat 5:00pm. 1h of it is still open. It's first in line today.")
    expect(m.actions).toEqual([
      { type: 'openTask', taskId: 'old', label: 'Move the due date' },
      { type: 'cutTask', taskId: 'old', label: 'Cut Old lab' },
    ])
  })

  it('ignores cut and done tasks', () => {
    const cut = scenario([task('c', 'Chem set', '2026-12-03T09:00', { cut: true })], { c: { shortfallMin: 30 } })
    expect(byId(msgs(cut), 'unfit:c')).toBeUndefined()
    const done = scenario([task('c', 'Chem set', '2026-12-03T09:00')], { c: { shortfallMin: 30, done: true } })
    expect(byId(msgs(done), 'unfit:c')).toBeUndefined()
  })
})

describe('pushed', () => {
  it('names the task and picks the lightest day before the deadline', () => {
    const m = byId(msgs(pushedScenario()), 'pushed')!
    // 4h pushed is over the 150m line, so this is critical (it was a warn before Revision 2).
    expect(m.level).toBe('critical')
    expect(m.text).toBe(
      "You've pushed 4h this week. Calc review now ends the night before the test. Add 1h on Wed or cut something.",
    )
    expect(m.actions).toEqual([
      { type: 'addTime', date: '2026-12-02', minutes: 60, label: 'Add 1h on Wed' },
      { type: 'openCutList', label: 'Choose what to cut' },
    ])
  })

  it('skips tasks that are short when naming what now ends before the deadline', () => {
    const a = task('a', 'Short task', '2026-12-03T09:00', { kind: 'test' })
    const b = task('b', 'Fitting task', '2026-12-04T09:00')
    const s = scenario([a, b], { a: { bufferDays: 1, shortfallMin: 60, remainingMin: 120 }, b: { bufferDays: 1 } }, { pushed: 240 })
    expect(byId(msgs(s), 'pushed')).toBeUndefined()
  })

  it('emits no pushed message when any open task is short', () => {
    const t = task('calc', 'Calc review', '2026-12-03T09:00', { kind: 'test' })
    const s = scenario([t], { calc: { bufferDays: 0, shortfallMin: 288, remainingMin: 300 } }, { pushed: 240 })
    const list = msgs(s)
    expect(byId(list, 'pushed')).toBeUndefined()
    expect(byId(list, 'unfit:calc')).toBeDefined()
  })

  it('says "the day of" when the buffer is 0', () => {
    const t = task('es', 'Essay', '2026-12-02T17:00')
    const s = scenario([t], { es: { bufferDays: 0 } }, { pushed: 120 })
    const m = byId(msgs(s), 'pushed')!
    expect(m.text).toBe("You've pushed 2h this week. Essay now ends the day of the deadline. Add 1h tomorrow or cut something.")
    expect(m.actions[0]).toMatchObject({ date: '2026-12-01', minutes: 60, label: 'Add 1h tomorrow' })
  })

  it('falls back to today when no day between today and the deadline day exists', () => {
    const m = byId(msgs(pushedTodayScenario()), 'pushed')!
    expect(m.text).toBe("You've pushed 3h 20m this week. Paper now ends the night before the deadline. Add 1h today or cut something.")
    expect(m.actions[0]).toEqual({ type: 'addTime', date: TODAY, minutes: 60, label: 'Add 1h today' })
  })

  it('breaks ties toward the earlier day', () => {
    const t = task('calc', 'Calc review', '2026-12-04T09:00', { kind: 'test' })
    const s = scenario([t], { calc: { bufferDays: 1 } }, {
      pushed: 180,
      days: days([plan('2026-12-01', { planned: 60 }), plan('2026-12-02', { planned: 60 }), plan('2026-12-03', { planned: 60 })]),
    })
    expect(byId(msgs(s), 'pushed')!.actions[0]).toMatchObject({ date: '2026-12-01' })
  })

  it('does not fire under 45 pushed minutes in 3 days, or when the task is done', () => {
    const t = task('calc', 'Calc review', '2026-12-03T09:00', { kind: 'test' })
    expect(byId(msgs(scenario([t], { calc: { bufferDays: 1 } }, { pushed: 44 })), 'pushed')).toBeUndefined()
    expect(byId(msgs(scenario([t], { calc: { bufferDays: 1 } }, { pushed: 300, pushed3: 44 })), 'pushed')).toBeUndefined()
    expect(byId(msgs(scenario([t], { calc: { bufferDays: 1, done: true } }, { pushed: 300 })), 'pushed')).toBeUndefined()
  })

  it('fires at 45 and is critical from 150', () => {
    const t = task('calc', 'Calc review', '2026-12-03T09:00', { kind: 'test' })
    const at = (n: number) => byId(msgs(scenario([t], { calc: { bufferDays: 1 } }, { pushed: n })), 'pushed')
    expect(at(45)?.level).toBe('warn')
    expect(at(149)?.level).toBe('warn')
    expect(at(150)?.level).toBe('critical')
    expect(at(300)?.level).toBe('critical')
  })

  it('uses the last 3 days to fire and the week total in the tight-task sentence', () => {
    const t = task('calc', 'Calc review', '2026-12-03T09:00', { kind: 'test' })
    const m = byId(msgs(scenario([t], { calc: { bufferDays: 1 } }, { pushed: 240, pushed3: 60 })), 'pushed')!
    expect(m.level).toBe('warn')
    expect(m.text).toMatch(/^You've pushed 4h this week\./)
  })

  it('without a tight task, says the plan absorbed it and how much slack is left', () => {
    const t = task('es', 'Essay', '2026-12-18T17:00')
    const s = scenario([t], { es: { bufferDays: 5 } }, { pushed: 75, free: 200 })
    const m = byId(msgs(s), 'pushed')!
    expect(m.level).toBe('warn')
    expect(m.text).toBe("You've pushed 1h 15m in the last 3 days. The plan absorbed it. That leaves 3h 20m of slack before Fri Dec 18.")
    expect(m.actions).toEqual([
      { type: 'addTime', date: TODAY, minutes: 30, label: 'Add 30m today' },
      { type: 'addTime', date: TODAY, minutes: 60, label: 'Add 1h today' },
    ])
    const hot = scenario([t], { es: { bufferDays: 5 } }, { pushed: 150, free: 200 })
    expect(byId(msgs(hot), 'pushed')!.level).toBe('critical')
  })
})

describe('pushed with work planned after the deadline', () => {
  it('says nothing about "now ends" when the buffer is negative and the task is short', () => {
    const t = task('econ', 'Econ project', '2026-12-02T09:00', { kind: 'project' })
    const s = scenario(
      [t],
      { econ: { shortfallMin: 60, lateMin: 60, bufferDays: -2, finishDate: '2026-12-04' } },
      { pushed: 90 },
    )
    const list = msgs(s)
    expect(byId(list, 'pushed')).toBeUndefined()
    expect(list.some((m) => m.text.includes('now ends'))).toBe(false)
    expect(byId(list, 'unfit:econ')!.level).toBe('critical')
  })

  it('does not say "now ends" for an overdue task with a negative buffer', () => {
    const t = task('old', 'Old lab', '2026-11-28T17:00')
    const s = scenario([t], { old: { shortfallMin: 60, lateMin: 60, bufferDays: -2 } }, { pushed: 90 })
    expect(msgs(s).some((m) => m.text.includes('now ends'))).toBe(false)
  })

  it('emits no pushed message while another task is short', () => {
    const a = task('econ', 'Econ project', '2026-12-02T09:00', { kind: 'project' })
    const b = task('es', 'Essay', '2026-12-04T17:00')
    const s = scenario([a, b], { econ: { shortfallMin: 60, lateMin: 60, bufferDays: -2 }, es: { bufferDays: 0 } }, { pushed: 90 })
    expect(byId(msgs(s), 'pushed')).toBeUndefined()
  })
})

describe('runs late and overdue', () => {
  it('says how far past the deadline a homework or project runs', () => {
    const t = task('econ', 'Econ project', '2026-12-03T09:00', { kind: 'project' })
    const s = scenario([t], { econ: { shortfallMin: 90, lateMin: 60, remainingMin: 120 } })
    const m = byId(msgs(s), 'unfit:econ')!
    expect(m.level).toBe('critical')
    expect(m.text).toBe('Econ project runs 1h 30m past its Thu 9:00am deadline. Add 1h 30m by Wed or cut something.')
    expect(m.actions).toEqual([
      { type: 'addTime', date: '2026-12-02', minutes: 90, label: 'Add 1h 30m on Wed' },
      { type: 'openCutList', label: 'Choose what to cut' },
    ])
  })

  it('keeps the "doesn\'t fit before" wording for tests', () => {
    const t = task('calc', 'Calc final review', '2026-12-03T09:00', { kind: 'test' })
    const m = byId(msgs(scenario([t], { calc: { shortfallMin: 30 } })), 'unfit:calc')!
    expect(m.text).toBe("Calc final review doesn't fit before Thu 9:00am. You're 30m short. Add 30m by Wed or cut something.")
  })

  it('says an overdue task is first in line, with the due-date and cut fixes', () => {
    const m = byId(msgs(overdueScenario()), 'unfit:old')!
    expect(m.text).toBe("Old lab was due Sat 5:00pm. 1h of it is still open. It's first in line today.")
    expect(m.actions).toEqual([
      { type: 'openTask', taskId: 'old', label: 'Move the due date' },
      { type: 'cutTask', taskId: 'old', label: 'Cut Old lab' },
    ])
  })

  it('says nothing about a passed test', () => {
    const t = task('old', 'Old quiz', '2026-11-28T09:00', { kind: 'test' })
    const s = scenario([t], { old: { remainingMin: 60 } })
    expect(s.schedule.tasks.old.passed).toBe(true)
    expect(msgs(s)).toEqual([])
    const loud = scenario([t], { old: { remainingMin: 60, bufferDays: 0, slackMin: 0, shortfallMin: 60 } }, { pushed: 300 })
    expect(msgs(loud).filter((m) => m.id !== 'pushed')).toEqual([])
    expect(byId(msgs(loud), 'pushed')).toBeUndefined()
    expect(buildReminders(loud.state, loud.schedule, loud.now)).toEqual([])
  })
})

describe('stuck', () => {
  const stuckScenario = (pushDays: ISODate[]): Scenario => {
    const t = task('econ', 'Econ draft', '2026-12-10T23:00', {
      chunks: [chunk('econ-c0', 30, { done: true, doneOn: '2026-11-25' }), chunk('econ-c1', 60), chunk('econ-c2', 60)],
    })
    return scenario([t], { econ: {} }, {
      edit: (s) => {
        for (const date of pushDays) s.pushLog.push({ date, minutes: 30, chunkId: 'econ-c1', reason: 'manual' })
      },
    })
  }

  it('fires after 3 days in a row, with a 15 minute start on the first unfinished chunk', () => {
    const m = byId(msgs(stuckScenario(['2026-11-29', '2026-11-28', '2026-11-27'])), 'stuck:econ')!
    expect(m.level).toBe('warn')
    expect(m.text).toBe('Econ draft has been pushed 3 days in a row. Start with just the first 15 minutes.')
    expect(m.actions).toEqual([{ type: 'startSmall', taskId: 'econ', chunkId: 'econ-c1', minutes: 15, label: 'Start 15 minutes' }])
  })

  it('needs 2 consecutive days ending yesterday', () => {
    expect(byId(msgs(stuckScenario(['2026-11-29', '2026-11-28'])), 'stuck:econ')?.text).toBe(
      'Econ draft has been pushed 2 days in a row. Start with just the first 15 minutes.',
    )
    expect(byId(msgs(stuckScenario(['2026-11-29'])), 'stuck:econ')).toBeUndefined()
    expect(byId(msgs(stuckScenario(['2026-11-29', '2026-11-27'])), 'stuck:econ')).toBeUndefined()
    expect(byId(msgs(stuckScenario(['2026-11-28', '2026-11-27'])), 'stuck:econ')).toBeUndefined()
    expect(byId(msgs(stuckScenario([])), 'stuck:econ')).toBeUndefined()
  })

  it('stays quiet when nothing remains on the task', () => {
    const s = stuckScenario(['2026-11-29', '2026-11-28'])
    s.schedule.tasks.econ.remainingMin = 0
    expect(byId(msgs(s), 'stuck:econ')).toBeUndefined()
    const done = stuckScenario(['2026-11-29', '2026-11-28'])
    done.schedule.tasks.econ.done = true
    expect(byId(msgs(done), 'stuck:econ')).toBeUndefined()
  })
})

describe('behind the clock', () => {
  const behindScenario = (edit?: DayPlan[]): Scenario =>
    scenario([task('econ', 'Econ essay', '2026-12-10T23:00')], { econ: {} }, { behind: 45, days: edit ? days(edit) : undefined })

  it('says what moves and offers 30 minutes or ending the day', () => {
    const m = byId(msgs(behindScenario()), 'behind')!
    expect(m.level).toBe('warn')
    expect(m.text).toBe(
      "45m of today's plan was set for earlier today. Keep going, or end the day and it moves to your next free time and counts as pushed.",
    )
    expect(m.actions).toEqual([
      { type: 'addTime', date: TODAY, minutes: 30, label: 'Add 30m today' },
      { type: 'endDay', label: 'End today' },
    ])
  })

  it('is suppressed on an ended day and absent at 0', () => {
    expect(byId(msgs(behindScenario([plan(TODAY, { ended: true })])), 'behind')).toBeUndefined()
    const none = scenario([task('econ', 'Econ essay', '2026-12-10T23:00')], { econ: {} })
    expect(byId(msgs(none), 'behind')).toBeUndefined()
  })
})

describe('low slack', () => {
  const lowScenario = (free = 70): Scenario => {
    const t = task('econ', 'Econ essay', '2026-12-18T17:00')
    return scenario([t], { econ: { bufferDays: 3 } }, {
      free,
      days: days([plan('2026-12-01', { planned: 90 }), plan('2026-12-02', { planned: 30 }), plan('2026-12-03', { planned: 30 })]),
    })
  }

  it('warns under 2h with the lightest day as the fix', () => {
    const m = byId(msgs(lowScenario()), 'low-slack')!
    expect(m.level).toBe('warn')
    expect(m.text).toBe('Only 1h 10m of unplanned time left before Fri Dec 18. One missed day pushes something late.')
    // Today (planned 0) is the lightest day from today on.
    expect(m.actions).toEqual([{ type: 'addTime', date: TODAY, minutes: 30, label: 'Add 30m today' }])
  })

  it('picks the lightest day from today, earliest on ties', () => {
    const s = lowScenario()
    const planned = [60, 90, 30, 30, 45, 45, 45, 45]
    s.schedule.days = days(planned.map((m, i) => plan(addDays(TODAY, i), { planned: m })))
    expect(byId(msgs(s), 'low-slack')!.actions[0]).toMatchObject({ date: '2026-12-02' })
  })

  it('never suggests the lastDeadline day, even when it is the lightest', () => {
    const s = lowScenario()
    // Dec 18 is the last deadline and has 0 planned minutes; every earlier day has more.
    const planned = [60, 90, 30, 30, 45, 45, 45, 45]
    s.schedule.days = [
      ...days(planned.map((m, i) => plan(addDays(TODAY, i), { planned: m }))),
      plan('2026-12-18', { planned: 0 }),
    ]
    expect(byId(msgs(s), 'low-slack')!.actions[0]).toMatchObject({ date: '2026-12-02' })
  })

  it('does not fire at 120m, when something is short, or when no work remains', () => {
    expect(byId(msgs(lowScenario(120)), 'low-slack')).toBeUndefined()
    expect(byId(msgs(lowScenario(119)), 'low-slack')).toBeDefined()
    const short = lowScenario()
    short.schedule.tasks.econ.shortfallMin = 30
    expect(byId(msgs(short), 'low-slack')).toBeUndefined()
    const none = lowScenario()
    none.schedule.tasks.econ.remainingMin = 0
    expect(byId(msgs(none), 'low-slack')).toBeUndefined()
  })
})

describe('unchecked homework', () => {
  const hwScenario = (n: number): Scenario => {
    const s = scenario([], {}, {
      edit: (st) => {
        st.courses = [{ id: 'c1', name: 'Physics', color: 0, dailyHomeworkMin: 30, homeworkDays: [0, 1, 2, 3, 4, 5, 6] }]
        for (let i = 1; i <= n; i++) {
          st.pushLog.push({ date: addDays(TODAY, -i), minutes: 30, homeworkCourseId: 'c1', reason: 'rollover' })
        }
      },
    })
    return s
  }

  it('counts the unchecked items and offers the review action', () => {
    const m = byId(msgs(hwScenario(3)), 'hw-unchecked')!
    expect(m.level).toBe('info')
    expect(m.text).toBe('3 homework items from earlier days are unchecked. Check them off or mark them as nothing assigned.')
    expect(m.actions).toEqual([{ type: 'openEarlierHomework', label: 'Review them' }])
  })

  it('uses singular wording for one item and is absent for none', () => {
    expect(byId(msgs(hwScenario(1)), 'hw-unchecked')!.text).toBe(
      '1 homework item from an earlier day is unchecked. Check it off or mark it as nothing assigned.',
    )
    expect(byId(msgs(hwScenario(0)), 'hw-unchecked')).toBeUndefined()
    const done = hwScenario(2)
    done.state.homeworkDone.push({ date: addDays(TODAY, -1), courseId: 'c1', loggedMin: 0 })
    expect(byId(msgs(done), 'hw-unchecked')!.text).toMatch(/^1 homework item/)
  })
})

describe('on track', () => {
  const trackScenario = (free = 200): Scenario =>
    scenario([task('econ', 'Econ essay', '2026-12-18T17:00')], { econ: { bufferDays: 5 } }, { free })

  it('says everything fits, with the spare time', () => {
    const m = byId(msgs(trackScenario()), 'on-track')!
    expect(m.level).toBe('info')
    expect(m.text).toBe('On track. Everything fits with 3h 20m to spare.')
    expect(m.actions).toEqual([])
  })

  it('does not appear next to any warn or critical message', () => {
    const cases: Scenario[] = [
      unfit(),
      tightScenario(),
      hwOverflowScenario(),
      scenario([task('econ', 'Econ essay', '2026-12-18T17:00')], { econ: {} }, { pushed: 60 }),
      scenario([task('econ', 'Econ essay', '2026-12-18T17:00')], { econ: {} }, { behind: 30 }),
      scenario([task('econ', 'Econ essay', '2026-12-18T17:00')], { econ: {} }, { free: 60 }),
    ]
    for (const s of cases) {
      const list = msgs(s)
      expect(list.some((m) => m.level === 'warn' || m.level === 'critical')).toBe(true)
      expect(byId(list, 'on-track')).toBeUndefined()
    }
  })

  it('is replaced by ahead or day-done, and needs work remaining', () => {
    const ahead = aheadScenario()
    expect(byId(msgs(ahead), 'on-track')).toBeUndefined()
    expect(byId(msgs(dayDoneScenario()), 'on-track')).toBeUndefined()
    const none = trackScenario()
    none.schedule.tasks.econ.remainingMin = 0
    expect(byId(msgs(none), 'on-track')).toBeUndefined()
  })
})

describe('day ended', () => {
  const endedScenario = (): Scenario =>
    scenario([task('econ', 'Econ essay', '2026-12-10T23:00')], { econ: {} }, {
      days: days([plan(TODAY, { ended: true })]),
      behind: 0,
      edit: (s) => s.workLog.push({ date: TODAY, minutes: 30, chunkId: 'econ-c1' }),
    })

  it('replaces day-done and nothing-today', () => {
    const m = byId(msgs(endedScenario()), 'day-ended')!
    expect(m.level).toBe('info')
    expect(m.text).toBe('Today is closed. What was left moved to the next free time.')
    expect(byId(msgs(endedScenario()), 'day-done')).toBeUndefined()
    const bare = endedScenario()
    bare.state.workLog = []
    expect(byId(msgs(bare), 'nothing-today')).toBeUndefined()
    expect(byId(msgs(bare), 'day-ended')).toBeDefined()
  })
})

describe('tight', () => {
  it('states the spare minutes and the consequence', () => {
    const m = byId(msgs(tightScenario()), 'tight:bio')!
    expect(m.level).toBe('warn')
    expect(m.text).toBe('Bio lab report fits with 20m to spare. Anything pushed from here goes past the deadline.')
    expect(m.actions).toEqual([
      { type: 'addTime', date: '2026-12-01', minutes: 30, label: 'Add 30m tomorrow' },
      { type: 'openCutList', label: 'Choose what to cut' },
    ])
  })

  it('does not fire at 30m of slack or when the deadline is more than 3 days out', () => {
    const t = task('bio', 'Bio lab report', '2026-12-02T17:00')
    expect(byId(msgs(scenario([t], { bio: { slackMin: 30 } })), 'tight:bio')).toBeUndefined()
    const far = task('bio', 'Bio lab report', '2026-12-05T17:00')
    expect(byId(msgs(scenario([far], { bio: { slackMin: 0 } })), 'tight:bio')).toBeUndefined()
  })
})

describe('homework overflow', () => {
  it('reports the real shortfall and a day to add time', () => {
    const m = byId(msgs(hwOverflowScenario()), 'hw-overflow')!
    expect(m.level).toBe('warn')
    expect(m.text).toBe("Today's homework doesn't fit in today's blocks. You're 40m short. Add 1h today.")
    expect(m.actions).toEqual([{ type: 'addTime', date: TODAY, minutes: 60, label: 'Add 1h today' }])
  })
})

describe('ahead', () => {
  it('fires with a buffer of 2+ days and time logged today', () => {
    const m = byId(msgs(aheadScenario()), 'ahead:econ')!
    expect(m.level).toBe('ahead')
    expect(m.text).toBe("You're 3 days ahead on Econ essay.")
  })

  it('fires for time logged yesterday', () => {
    const s = aheadScenario()
    s.state.workLog = [{ date: '2026-11-29', minutes: 25, chunkId: 'econ-c1' }]
    expect(byId(msgs(s), 'ahead:econ')).toBeDefined()
  })

  it('does not fire without recent logged work', () => {
    const none = aheadScenario()
    none.state.workLog = []
    expect(byId(msgs(none), 'ahead:econ')).toBeUndefined()
    const old = aheadScenario()
    old.state.workLog = [{ date: '2026-11-28', minutes: 60, chunkId: 'econ-c1' }]
    expect(byId(msgs(old), 'ahead:econ')).toBeUndefined()
    const other = aheadScenario()
    other.state.workLog = [{ date: TODAY, minutes: 60, chunkId: 'some-other-chunk' }]
    expect(byId(msgs(other), 'ahead:econ')).toBeUndefined()
  })

  it('does not fire with bufferDays under 2 or nothing remaining', () => {
    const one = aheadScenario()
    one.schedule.tasks.econ.bufferDays = 1
    expect(byId(msgs(one), 'ahead:econ')).toBeUndefined()
    const finished = aheadScenario()
    finished.schedule.tasks.econ.remainingMin = 0
    expect(byId(msgs(finished), 'ahead:econ')).toBeUndefined()
  })
})

describe('day done and nothing planned', () => {
  it('reports the minutes logged when nothing is left for today', () => {
    const m = byId(msgs(dayDoneScenario()), 'day-done')!
    expect(m.level).toBe('info')
    expect(m.text).toBe("Today's plan is done: 2h 15m.")
  })

  it('is not done while something is still planned today', () => {
    const s = dayDoneScenario()
    s.schedule.days = days([plan(TODAY, { blocks: [pblock('b1', TODAY, '15:00', 60, [alloc('t', 'c', 30)])] })])
    expect(byId(msgs(s), 'day-done')).toBeUndefined()
  })

  it('says so when no blocks are set and work is open', () => {
    const m = byId(msgs(noBlocksScenario()), 'nothing-today')!
    expect(m.level).toBe('info')
    expect(m.text).toBe('No work time is set for today. 1h 30m of work is still open.')
    expect(m.actions).toEqual([{ type: 'addTime', date: TODAY, minutes: 60, label: 'Add 1h today' }])
  })

  it('says so when blocks exist but nothing is planned', () => {
    const m = byId(msgs(blocksNoWorkScenario()), 'nothing-today')!
    expect(m.text).toBe('Nothing is planned for today. 1h 30m of work is still open.')
    expect(m.actions).toHaveLength(1)
  })

  it('stays quiet when there is no open work', () => {
    expect(msgs(scenario([], {}))).toEqual([])
  })
})

describe('ordering and cap', () => {
  it('sorts critical, warn, ahead, info; soonest deadline first; caps at 4', () => {
    const list = msgs(capScenario())
    expect(list.map((m) => m.id)).toEqual(['unfit:b', 'unfit:a', 'tight:d', 'ahead:e'])
  })

  it('keeps the cap of 4 with the new rules, critical first', () => {
    const t = (id: string, title: string, due: string) => task(id, title, due, { chunks: [chunk(`${id}-c1`), chunk(`${id}-c2`)] })
    const a = t('a', 'Alpha paper', '2026-12-04T17:00')
    const b = t('b', 'Beta project', '2026-12-05T17:00')
    const s = scenario([a, b], { a: { shortfallMin: 30, bufferDays: 1 }, b: { bufferDays: 4 } }, {
      pushed: 200,
      behind: 30,
      free: 60,
      edit: (st) => {
        st.pushLog.push(
          { date: '2026-11-29', minutes: 30, chunkId: 'b-c1', reason: 'manual' },
          { date: '2026-11-28', minutes: 30, chunkId: 'b-c1', reason: 'manual' },
        )
      },
    })
    const list = msgs(s)
    expect(list).toHaveLength(4)
    // 'pushed' is not emitted while anything is short.
    expect(list.map((m) => m.id)).toEqual(['unfit:a', 'behind', 'stuck:b', 'nothing-today'])
    expect(list.map((m) => m.level)).toEqual(['critical', 'warn', 'warn', 'info'])
    // low-slack is cut by the cap, not skipped by the rule.
    s.schedule.tasks.a.shortfallMin = 0
    expect(byId(msgs(s), 'low-slack')).toBeDefined()
  })

  it('puts ahead before info when nothing else competes', () => {
    const s = aheadScenario()
    s.schedule.days = days([plan(TODAY)])
    s.state.workLog.push({ date: TODAY, minutes: 10, chunkId: 'other' })
    const ids = msgs(s).map((m) => m.id)
    expect(ids).toEqual(['ahead:econ', 'day-done'])
  })
})

// ---------- reminders ----------

describe('buildReminders', () => {
  it('schedules block starts for future blocks today and tomorrow that have work', () => {
    const s = remindersScenario()
    const r = buildReminders(s.state, s.schedule, s.now).filter((x) => x.kind === 'blockStart')
    expect(r.map((x) => x.tag)).toEqual(['block:b2', 'block:b3'])
    expect(r[0]).toEqual({
      at: '2026-11-30T15:00',
      kind: 'blockStart',
      title: 'Work block, 45m',
      body: 'Econ essay: outline, 45m. Starts now.',
      tag: 'block:b2',
    })
    expect(r[1].at).toBe('2026-12-01T09:00')
    expect(r[1].body).toBe('Econ essay: draft, 1h. Starts now.')
  })

  it('adds a falling-behind reminder at the end of the last block when work is unchecked', () => {
    const s = remindersScenario()
    const r = buildReminders(s.state, s.schedule, s.now).filter((x) => x.kind === 'fallingBehind')
    expect(r).toEqual([
      {
        at: '2026-11-30T16:00',
        kind: 'fallingBehind',
        title: "Today's plan, 4:00pm",
        body: "1h 30m of today's plan is still unchecked. Check it off or push it to tomorrow.",
        tag: 'behind:2026-11-30',
      },
    ])
  })

  it('respects the blockStart toggle', () => {
    const s = remindersScenario(NOW, (st) => {
      st.settings.reminders.blockStart = false
    })
    const r = buildReminders(s.state, s.schedule, s.now)
    expect(r.some((x) => x.kind === 'blockStart')).toBe(false)
    expect(r.some((x) => x.kind === 'fallingBehind')).toBe(true)
  })

  it('respects the fallingBehind toggle, including for critical messages', () => {
    const s = unfit()
    s.state.settings.reminders.fallingBehind = false
    expect(buildReminders(s.state, s.schedule, s.now)).toEqual([])
    const t = remindersScenario(NOW, (st) => {
      st.settings.reminders.fallingBehind = false
    })
    const r = buildReminders(t.state, t.schedule, t.now)
    expect(r.some((x) => x.kind === 'fallingBehind')).toBe(false)
    expect(r.some((x) => x.kind === 'blockStart')).toBe(true)
  })

  it('sends a reminder for a critical message', () => {
    const s = unfit()
    const r = buildReminders(s.state, s.schedule, s.now)
    expect(r).toEqual([
      {
        at: NOW,
        kind: 'fallingBehind',
        title: 'Plan needs a decision',
        body: "Calc final review doesn't fit before Thu 9:00am. You're 1h 30m short. Add 1h 30m by Wed or cut something.",
        tag: 'critical:unfit:calc:2026-11-30',
      },
    ])
  })

  it('never schedules in the past', () => {
    for (const now of ['2026-11-30T08:00', '2026-11-30T15:00', '2026-11-30T15:30', '2026-11-30T16:30', '2026-12-01T09:00']) {
      const s = remindersScenario(now)
      for (const r of buildReminders(s.state, s.schedule, now)) expect(r.at >= now).toBe(true)
    }
    const late = remindersScenario('2026-11-30T16:30')
    expect(buildReminders(late.state, late.schedule, late.now).map((r) => r.tag)).toEqual(['block:b3'])
    const mid = remindersScenario('2026-11-30T15:30')
    expect(buildReminders(mid.state, mid.schedule, mid.now).map((r) => r.tag)).toEqual(['behind:2026-11-30', 'block:b3'])
  })

  it('sends no block-start reminder on an ended day, and none for a passed test', () => {
    const s = remindersScenario()
    s.schedule.days[0].ended = true
    const r = buildReminders(s.state, s.schedule, s.now)
    expect(r.filter((x) => x.kind === 'blockStart').map((x) => x.tag)).toEqual(['block:b3'])
    expect(r.some((x) => x.tag === 'behind:2026-11-30')).toBe(false)
  })

  it('sends a falling-behind reminder when behind the clock, even with nothing else unchecked', () => {
    const s = remindersScenario()
    s.schedule.days[0].blocks.forEach((pb) => (pb.allocations = []))
    s.schedule.behindClockMin = 30
    const r = buildReminders(s.state, s.schedule, s.now).filter((x) => x.kind === 'fallingBehind')
    expect(r).toEqual([
      {
        at: '2026-11-30T16:00',
        kind: 'fallingBehind',
        title: "Today's plan, 4:00pm",
        body: "30m of today's plan is still unchecked. Check it off or push it to tomorrow.",
        tag: 'behind:2026-11-30',
      },
    ])
  })

  it('lists extra allocations in the body', () => {
    const s = remindersScenario()
    s.schedule.days[0].blocks[1].allocations = [
      alloc('econ', 'econ-c1', 20),
      alloc('econ', 'econ-c2', 15),
      { kind: 'homework', courseId: 'c1', minutes: 10, partial: false, start: '09:40' },
    ]
    s.state.courses = [{ id: 'c1', name: 'Physics', color: 0, dailyHomeworkMin: 10, homeworkDays: [1] }]
    const r = buildReminders(s.state, s.schedule, s.now).find((x) => x.tag === 'block:b2')!
    expect(r.body).toBe('Econ essay: outline, 20m. Econ essay: draft, 15m. Plus 1 more. Starts now.')
  })
})

// ---------- support ask ----------

describe('shouldShowSupportAsk', () => {
  const doneChunk = (id: string, doneOn: ISODate = '2026-11-29'): Chunk => chunk(id, 30, { done: true, doneOn })
  const doneTask = (id: string, groupId?: string, doneOn?: ISODate): Task =>
    task(id, `Task ${id}`, '2026-12-05T17:00', { groupId, chunks: [doneChunk(`${id}-c`, doneOn)] })
  const setup = (tasks: Task[]): Scenario => scenario(tasks, Object.fromEntries(tasks.map((t) => [t.id, { done: true, remainingMin: 0 }])))

  it('is false once the ask has been shown', () => {
    const s = setup([doneTask('a', 'g'), doneTask('b', 'g'), doneTask('c', 'g')])
    s.state.settings.supportAskShown = true
    expect(shouldShowSupportAsk(s.state, s.schedule)).toBe(false)
  })

  it('is true after finishing a template group of 3 or more', () => {
    const s = setup([doneTask('a', 'g'), doneTask('b', 'g'), doneTask('c', 'g')])
    expect(shouldShowSupportAsk(s.state, s.schedule)).toBe(true)
  })

  it('is false for a group of 2, an unfinished group, or a group finished long ago', () => {
    expect(shouldShowSupportAsk(...args(setup([doneTask('a', 'g'), doneTask('b', 'g')])))).toBe(false)
    const open = task('c', 'Task c', '2026-12-05T17:00', { groupId: 'g' })
    const s = setup([doneTask('a', 'g'), doneTask('b', 'g')])
    s.state.tasks.push(open)
    s.schedule.tasks.c = status(open)
    expect(shouldShowSupportAsk(s.state, s.schedule)).toBe(false)
    const old = setup([doneTask('a', 'g', '2026-11-20'), doneTask('b', 'g', '2026-11-20'), doneTask('c', 'g', '2026-11-20')])
    expect(shouldShowSupportAsk(old.state, old.schedule)).toBe(false)
  })

  it('is true at 25 completed chunks and false at 24', () => {
    const many = (n: number): Scenario => {
      const chunks = Array.from({ length: n }, (_, i) => doneChunk(`k${i}`, '2026-11-01'))
      const t = task('big', 'Big project', '2026-12-20T17:00', { chunks })
      return scenario([t], { big: { done: true, remainingMin: 0 } })
    }
    expect(shouldShowSupportAsk(...args(many(25)))).toBe(true)
    expect(shouldShowSupportAsk(...args(many(24)))).toBe(false)
  })

  it('is false while something is critical', () => {
    const s = setup([doneTask('a', 'g'), doneTask('b', 'g'), doneTask('c', 'g')])
    const bad = task('bad', 'Calc final review', '2026-12-03T09:00')
    s.state.tasks.push(bad)
    s.schedule.tasks.bad = status(bad, { shortfallMin: 30 })
    expect(shouldShowSupportAsk(s.state, s.schedule)).toBe(false)
  })

  it('is false while the pushed message is critical', () => {
    const s = setup([doneTask('a', 'g'), doneTask('b', 'g'), doneTask('c', 'g')])
    const open = task('open', 'Econ essay', '2026-12-18T17:00')
    s.state.tasks.push(open)
    s.schedule.tasks.open = status(open, { bufferDays: 5 })
    s.schedule.pushedLast3DaysMin = 200
    s.schedule.lastDeadline = '2026-12-18'
    expect(buildMessages(s.state, s.schedule, s.now)[0].id).toBe('pushed')
    expect(shouldShowSupportAsk(s.state, s.schedule)).toBe(false)
  })

  it('is false while today has unfinished planned work or homework overflow', () => {
    const planned = setup([doneTask('a', 'g'), doneTask('b', 'g'), doneTask('c', 'g')])
    planned.schedule.days = days([plan(TODAY, { blocks: [pblock('b1', TODAY, '15:00', 60, [alloc('x', 'y', 30)])] })])
    expect(shouldShowSupportAsk(planned.state, planned.schedule)).toBe(false)
    const overflow = setup([doneTask('a', 'g'), doneTask('b', 'g'), doneTask('c', 'g')])
    overflow.schedule.days = days([plan(TODAY, { overflow: 20 })])
    expect(shouldShowSupportAsk(overflow.state, overflow.schedule)).toBe(false)
  })
})

function args(s: Scenario): [AppState, Schedule] {
  return [s.state, s.schedule]
}

// ---------- sweep ----------

describe('tone sweep', () => {
  const banned = [/lazy/i, /should have/i, /failed/i, /again\?/i, /disappoint/i, /great job/i, /streak/i, /!/, /\p{Extended_Pictographic}/u]

  it('no message or reminder text has banned words, hype or emoji, and every critical/warn has an action', () => {
    const scenarios = allScenarios()
    let checked = 0
    for (const s of scenarios) {
      for (const m of buildMessages(s.state, s.schedule, s.now)) {
        for (const re of banned) expect(m.text, m.id).not.toMatch(re)
        if (m.level === 'critical' || m.level === 'warn') expect(m.actions.length, m.id).toBeGreaterThan(0)
        for (const a of m.actions) for (const re of banned) expect(a.label, m.id).not.toMatch(re)
        checked++
      }
      for (const r of buildReminders(s.state, s.schedule, s.now)) {
        for (const re of banned) {
          expect(r.title, r.tag).not.toMatch(re)
          expect(r.body, r.tag).not.toMatch(re)
        }
        checked++
      }
    }
    expect(checked).toBeGreaterThan(20)
  })

  it('is deterministic', () => {
    for (const s of allScenarios()) {
      expect(buildMessages(s.state, s.schedule, s.now)).toEqual(buildMessages(s.state, s.schedule, s.now))
    }
  })
})
