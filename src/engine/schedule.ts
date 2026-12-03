// The scheduler. Pure and deterministic: no clock, no storage, never mutates its input.
// Rules are numbered as in SPEC.md "Scheduling rules".
import type {
  Allocation,
  AppState,
  Chunk,
  DayHistory,
  DayPlan,
  ISODate,
  ISODateTime,
  PlannedBlock,
  PushEntry,
  Schedule,
  Task,
  TaskStatus,
  TimeBlock,
  UncheckedHomework,
} from '../types'
import {
  addDays,
  addMinutes,
  at,
  clockToMin,
  dateOf,
  daysBetween,
  minToClock,
  minutesBetween,
  timeOf,
  weekdayOf,
} from './time'

const MIN_HORIZON_DAYS = 7
const MAX_HORIZON_DAYS = 120
/** Smallest piece of a chunk the scheduler will place, unless it is the whole remainder (S2). */
const MIN_PIECE = 15
/** The per-day limit lift (S4) re-runs the plan at most this many times in all. */
const MAX_RUNS = 4
/** A chunk that is fully logged but not checked off still needs this long. */
const CHECKOFF_MIN = 5
/** Rollover never looks back further than this many days. */
const MAX_ROLLOVER_DAYS = 120

const KIND_ORDER: Record<Task['kind'], number> = { test: 0, project: 1, homework: 2 }

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

// ---------- Rule 1: blocks for a day ----------

export function blocksForDate(state: AppState, date: ISODate): TimeBlock[] {
  let blocks: TimeBlock[]
  if (Object.prototype.hasOwnProperty.call(state.dayBlocks, date)) {
    blocks = state.dayBlocks[date].map((b) => ({ ...b }))
  } else {
    const wd = weekdayOf(date)
    blocks = state.weeklyBlocks
      .filter((w) => w.weekday === wd)
      .map((w) => ({ id: `w:${w.id}:${date}`, date, start: w.start, minutes: w.minutes }))
  }
  return blocks.sort((a, b) => clockToMin(a.start) - clockToMin(b.start) || cmp(a.id, b.id))
}

// ---------- Rule 2: busy overlap ----------

/** Merged busy intervals for one date, in minutes from that date's midnight (may extend outside 0..1440). */
function busyIntervals(state: AppState, date: ISODate): Array<[number, number]> {
  const raw: Array<[number, number]> = []
  for (const e of state.busy) {
    if (dateOf(e.start) > addDays(date, 1) || dateOf(e.end) < date) continue
    const s = daysBetween(date, dateOf(e.start)) * 1440 + clockToMin(e.start.slice(11, 16))
    const en = daysBetween(date, dateOf(e.end)) * 1440 + clockToMin(e.end.slice(11, 16))
    if (en > s) raw.push([s, en])
  }
  raw.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const merged: Array<[number, number]> = []
  for (const iv of raw) {
    const last = merged[merged.length - 1]
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1])
    else merged.push([iv[0], iv[1]])
  }
  return merged
}

function overlapMin(start: number, end: number, merged: Array<[number, number]>): number {
  let total = 0
  for (const [s, e] of merged) total += Math.max(0, Math.min(e, end) - Math.max(s, start))
  return total
}

// ---------- Core build ----------

interface Slot {
  date: ISODate
  dayIdx: number
  block: TimeBlock
  /** ISODateTime at which the full block ends. */
  end: ISODateTime
  usable: number
  busyOverlap: number
  /** Free minutes after homework was reserved (before any task work). */
  cap: number
  free: number
  allocs: Allocation[]
  /** Free clock intervals (minutes from the date's midnight), after busy time and logged-today minutes. */
  intervals: Array<[number, number]>
}

interface Built {
  schedule: Schedule
  /** Homework reserved per date (full daily amount, whether or not it fit). */
  homework: Map<ISODate, Array<{ courseId: string; minutes: number }>>
}

interface BuildOpts {
  /** Tasks whose per-day limit is ignored (S4). */
  lifted: Set<string>
}

const isUnfinished = (t: Task): boolean => !t.cut && t.chunks.some((c) => !c.done)

/** A test whose due time has passed (S3): its prep is dropped from the plan. */
const isPassedTest = (t: Task, now: ISODateTime): boolean => t.kind === 'test' && t.due <= now

function chunkRemaining(c: Chunk): number {
  if (c.done) return 0
  const r = Math.max(0, c.estMin - c.loggedMin)
  return r === 0 ? CHECKOFF_MIN : r
}

/** Block minus merged busy intervals, as free [start, end) intervals in minutes from midnight. */
function freeIntervals(start: number, minutes: number, merged: Array<[number, number]>): Array<[number, number]> {
  const out: Array<[number, number]> = []
  let pos = start
  const end = start + minutes
  for (const [s, e] of merged) {
    if (e <= pos) continue
    if (s >= end) break
    if (s > pos) out.push([pos, s])
    pos = Math.max(pos, e)
  }
  if (pos < end) out.push([pos, end])
  return out
}

/** Remove the first `n` minutes from a list of free intervals. */
function consumeIntervals(list: Array<[number, number]>, n: number): void {
  let left = n
  while (left > 0 && list.length > 0) {
    const [s, e] = list[0]
    const len = e - s
    if (len <= left) {
      left -= len
      list.shift()
    } else {
      list[0] = [s + left, e]
      left = 0
    }
  }
}

function build(state: AppState, now: ISODateTime, opts: BuildOpts): Built {
  const today = dateOf(now)
  const ended = state.endedDay === today

  // Rule 3 (+S3): horizon. Passed tests do not count.
  const active = state.tasks.filter((t) => isUnfinished(t) && !isPassedTest(t, now))
  let horizon = MIN_HORIZON_DAYS
  for (const t of active) horizon = Math.max(horizon, daysBetween(today, dateOf(t.due)) + 1)
  horizon = Math.min(MAX_HORIZON_DAYS, horizon)

  // Rules 1-2: blocks and usable minutes.
  const slots: Slot[] = []
  const daySlots: Slot[][] = []
  const dates: ISODate[] = []
  const loggedToday = state.workLog.reduce((sum, w) => (w.date === today ? sum + w.minutes : sum), 0)
  let loggedLeft = loggedToday
  for (let i = 0; i < horizon; i++) {
    const date = addDays(today, i)
    dates.push(date)
    const merged = state.busy.length > 0 ? busyIntervals(state, date) : []
    const list: Slot[] = []
    for (const block of blocksForDate(state, date)) {
      const s = clockToMin(block.start)
      const overlap = merged.length > 0 ? Math.min(block.minutes, overlapMin(s, s + block.minutes, merged)) : 0
      const intervals = freeIntervals(s, block.minutes, merged)
      let usable = Math.max(0, block.minutes - overlap)
      if (i === 0 && ended) {
        usable = 0
        intervals.length = 0
      } else if (i === 0 && loggedLeft > 0) {
        const take = Math.min(loggedLeft, usable)
        usable -= take
        loggedLeft -= take
        consumeIntervals(intervals, take)
      }
      const slot: Slot = {
        date,
        dayIdx: i,
        block,
        end: addMinutes(at(date, block.start), block.minutes),
        usable,
        busyOverlap: overlap,
        cap: usable,
        free: usable,
        allocs: [],
        intervals,
      }
      list.push(slot)
      slots.push(slot)
    }
    daySlots.push(list)
  }

  // Rule 4: daily homework first (S5: nothing on an ended day).
  const homework = new Map<ISODate, Array<{ courseId: string; minutes: number }>>()
  const overflow: number[] = dates.map(() => 0)
  const hwDone = new Set(state.homeworkDone.map((h) => `${h.date}|${h.courseId}`))
  dates.forEach((date, i) => {
    const reserved: Array<{ courseId: string; minutes: number }> = []
    homework.set(date, reserved)
    if (i === 0 && ended) return
    const wd = weekdayOf(date)
    for (const course of state.courses) {
      if (course.dailyHomeworkMin <= 0 || !course.homeworkDays.includes(wd)) continue
      if (hwDone.has(`${date}|${course.id}`)) continue
      const loggedHw =
        i === 0
          ? state.workLog.reduce(
              (sum, w) => (w.date === today && w.homeworkCourseId === course.id ? sum + w.minutes : sum),
              0,
            )
          : 0
      const need = Math.max(0, course.dailyHomeworkMin - loggedHw)
      if (need === 0) continue
      reserved.push({ courseId: course.id, minutes: need })
      let rem = need
      for (const slot of daySlots[i]) {
        if (rem <= 0) break
        const p = Math.min(rem, slot.free)
        if (p <= 0) continue
        slot.free -= p
        rem -= p
        slot.allocs.push({
          kind: 'homework',
          courseId: course.id,
          minutes: p,
          partial: p < need,
          start: '00:00',
        })
      }
      overflow[i] += rem
    }
  })
  for (const slot of slots) slot.cap = slot.free

  // Rule 5: tasks soonest deadline first.
  const ordered = [...active].sort(
    (a, b) =>
      cmp(a.due, b.due) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || cmp(a.title, b.title) || cmp(a.id, b.id),
  )
  const chunkRem = new Map<string, number>()
  const chunkTotal = new Map<string, number>()
  const remainingByTask = new Map<string, number>()
  /** S1: each chunk's effective notBefore (max over itself and the unfinished chunks before it). */
  const effNotBefore = new Map<string, ISODate>()
  for (const t of ordered) {
    let total = 0
    let nb = ''
    for (const c of t.chunks) {
      const r = chunkRemaining(c)
      if (!c.done && c.notBefore !== undefined && c.notBefore > nb) nb = c.notBefore
      effNotBefore.set(c.id, nb)
      chunkRem.set(c.id, r)
      chunkTotal.set(c.id, r)
      total += r
    }
    remainingByTask.set(t.id, total)
  }
  const taskRem = new Map(remainingByTask)
  const placedTotal = new Map<string, number>()
  const lateTotal = new Map<string, number>()
  const finishOf = new Map<string, ISODate>()

  // Rule 8: slack, from usable minutes after homework.
  const slackOf = new Map<string, number>()
  for (const task of ordered) {
    let cap = 0
    for (const s of slots) {
      if (s.end <= task.due && (task.startOn === undefined || s.date >= task.startOn)) cap += s.cap
    }
    let dueBefore = 0
    for (const o of ordered) if (o.due <= task.due) dueBefore += remainingByTask.get(o.id) ?? 0
    slackOf.set(task.id, Math.max(0, cap - dueBefore))
  }

  // S2: fill day by day, two passes per day.
  const limitOf = (t: Task, pass: 1 | 2): number => {
    const m = t.maxPerDayMin
    if (m === undefined || m <= 0 || opts.lifted.has(t.id)) return Infinity
    return pass === 1 ? m : m * 2
  }
  const pending = ordered.filter((t) => (taskRem.get(t.id) ?? 0) > 0)
  for (let i = 0; i < dates.length; i++) {
    if (pending.length === 0) break
    const date = dates[i]
    const dslots = daySlots[i]
    if (dslots.every((s) => s.free <= 0)) continue
    const placedToday = new Map<string, number>()
    const lastSlot = new Map<string, number>()
    for (const pass of [1, 2] as const) {
      for (const task of pending) {
        if ((taskRem.get(task.id) ?? 0) <= 0) continue
        if (task.startOn !== undefined && date < task.startOn) continue
        let budget = limitOf(task, pass) - (placedToday.get(task.id) ?? 0)
        if (budget <= 0) continue
        const canBeLate = task.kind !== 'test'
        for (const chunk of task.chunks) {
          if (budget <= 0) break
          let r = chunkRem.get(chunk.id) ?? 0
          if (r <= 0) continue
          const nb = effNotBefore.get(chunk.id) ?? ''
          if (nb !== '' && date < nb) break // later chunks are gated at least as long
          let want = Math.min(r, budget)
          for (let si = lastSlot.get(task.id) ?? 0; si < dslots.length; si++) {
            const slot = dslots[si]
            if (want <= 0) break
            if (slot.free <= 0) continue
            const late = slot.end > task.due
            if (late && !canBeLate) continue
            const p = Math.min(want, slot.free)
            if (p < MIN_PIECE && p < want) continue
            slot.free -= p
            r -= p
            want -= p
            budget -= p
            const last = slot.allocs[slot.allocs.length - 1]
            if (last && last.kind === 'chunk' && last.chunkId === chunk.id && !!last.late === late) {
              last.minutes += p
            } else {
              const a: Allocation = {
                kind: 'chunk',
                taskId: task.id,
                chunkId: chunk.id,
                minutes: p,
                partial: false,
                start: '00:00',
              }
              if (late) a.late = true
              slot.allocs.push(a)
            }
            placedToday.set(task.id, (placedToday.get(task.id) ?? 0) + p)
            lastSlot.set(task.id, si)
            placedTotal.set(task.id, (placedTotal.get(task.id) ?? 0) + p)
            taskRem.set(task.id, (taskRem.get(task.id) ?? 0) - p)
            if (late) lateTotal.set(task.id, (lateTotal.get(task.id) ?? 0) + p)
            finishOf.set(task.id, date)
          }
          chunkRem.set(chunk.id, r)
          if (want > 0) break
        }
      }
    }
  }

  // S6: clock layout. Allocations are laid end to end through each block's free intervals.
  const nowMin = clockToMin(timeOf(now))
  let behind = 0
  for (const slot of slots) {
    let ii = 0
    let used = 0
    for (const a of slot.allocs) {
      while (ii < slot.intervals.length && used >= slot.intervals[ii][1] - slot.intervals[ii][0]) {
        ii++
        used = 0
      }
      const ivs = slot.intervals
      const startAbs = ii < ivs.length ? ivs[ii][0] + used : clockToMin(slot.block.start)
      let left = a.minutes
      let endAbs = startAbs
      while (left > 0 && ii < ivs.length) {
        const avail = ivs[ii][1] - ivs[ii][0] - used
        const t = Math.min(avail, left)
        used += t
        left -= t
        endAbs = ivs[ii][0] + used
        if (left > 0) {
          ii++
          used = 0
        }
      }
      a.start = minToClock(((startAbs % 1440) + 1440) % 1440)
      if (a.kind === 'chunk' && a.chunkId) a.partial = a.minutes < (chunkTotal.get(a.chunkId) ?? 0)
      if (slot.dayIdx === 0 && !ended && endAbs <= nowMin) behind += a.minutes
    }
  }

  // Statuses.
  const statuses: Record<string, TaskStatus> = {}
  let totalShortfall = 0
  for (const task of ordered) {
    const remaining = remainingByTask.get(task.id) ?? 0
    const unplaced = taskRem.get(task.id) ?? 0
    const lateMin = lateTotal.get(task.id) ?? 0
    const shortfall = lateMin + unplaced
    totalShortfall += shortfall
    const finish = finishOf.get(task.id)
    statuses[task.id] = {
      taskId: task.id,
      remainingMin: remaining,
      shortfallMin: shortfall,
      lateMin,
      overdue: task.due <= now && remaining > 0,
      passed: false,
      capLifted: opts.lifted.has(task.id),
      slackMin: slackOf.get(task.id) ?? 0,
      finishDate: finish,
      bufferDays: finish === undefined ? undefined : daysBetween(finish, dateOf(task.due)),
      minutesToDue: minutesBetween(now, task.due),
      done: false,
    }
  }

  // Tasks that are done, cut or passed still get a status so callers can index by id.
  for (const t of state.tasks) {
    if (statuses[t.id]) continue
    statuses[t.id] = {
      taskId: t.id,
      remainingMin: 0,
      shortfallMin: 0,
      lateMin: 0,
      overdue: false,
      passed: !t.cut && isUnfinished(t) && isPassedTest(t, now),
      capLifted: false,
      slackMin: 0,
      finishDate: undefined,
      bufferDays: undefined,
      minutesToDue: minutesBetween(now, t.due),
      done: t.chunks.every((c) => c.done),
    }
  }

  const days: DayPlan[] = dates.map((date, i) => {
    const blocks: PlannedBlock[] = daySlots[i].map((s) => ({
      block: s.block,
      usableMin: s.usable,
      busyOverlapMin: s.busyOverlap,
      allocations: s.allocs,
      freeMin: s.free,
    }))
    const plan: DayPlan = {
      date,
      blocks,
      plannedMin: blocks.reduce((sum, b) => sum + b.allocations.reduce((x, a) => x + a.minutes, 0), 0),
      freeMin: blocks.reduce((sum, b) => sum + b.freeMin, 0),
      homeworkOverflowMin: overflow[i],
    }
    if (i === 0 && ended) plan.ended = true
    return plan
  })

  // Rule 9 + S7: pushed totals, last deadline, total free time.
  const weekStart = addDays(today, -6)
  const threeStart = addDays(today, -2)
  let pushed = 0
  let pushed3 = 0
  for (const p of state.pushLog) {
    if (p.date >= weekStart && p.date <= today) pushed += p.minutes
    if (p.date >= threeStart && p.date <= today) pushed3 += p.minutes
  }
  let lastDeadline: ISODate | undefined
  let lastDue: ISODateTime | undefined
  for (const t of active) {
    const d = dateOf(t.due)
    if (lastDeadline === undefined || d > lastDeadline) lastDeadline = d
    if (lastDue === undefined || t.due > lastDue) lastDue = t.due
  }
  // Slack left: free minutes only in blocks that end at or before the last deadline's date-time.
  // Free time later on the deadline day, after the deadline has passed, is not slack.
  let totalFree = 0
  if (lastDue !== undefined) {
    for (let i = 0; i < days.length; i++) {
      daySlots[i].forEach((slot, j) => {
        if (slot.end <= lastDue) totalFree += days[i].blocks[j].freeMin
      })
    }
  }

  return {
    schedule: {
      today,
      days,
      tasks: statuses,
      pushedThisWeekMin: pushed,
      pushedLast3DaysMin: pushed3,
      totalShortfallMin: totalShortfall,
      totalFreeMin: totalFree,
      lastDeadline,
      behindClockMin: behind,
    },
    homework,
  }
}

/** S4: lift the per-day limit for tasks that would otherwise run short, then plan again. */
function buildLifted(state: AppState, now: ISODateTime): Built {
  const lifted = new Set<string>()
  let built = build(state, now, { lifted })
  for (let run = 1; run < MAX_RUNS; run++) {
    const next = state.tasks.filter((t) => {
      const st = built.schedule.tasks[t.id]
      return st && st.shortfallMin > 0 && t.maxPerDayMin !== undefined && t.maxPerDayMin > 0 && !lifted.has(t.id)
    })
    if (next.length === 0) break
    for (const t of next) lifted.add(t.id)
    built = build(state, now, { lifted })
  }
  return built
}

export function computeSchedule(state: AppState, now: ISODateTime): Schedule {
  return buildLifted(state, now).schedule
}

// ---------- Rollover ----------

/** The state as it stood at the end of day `d`: later logs, check-offs and tasks are removed. */
function stateAsOf(state: AppState, d: ISODate): AppState {
  const laterLog = new Map<string, number>()
  for (const w of state.workLog) {
    if (w.date > d && w.chunkId) laterLog.set(w.chunkId, (laterLog.get(w.chunkId) ?? 0) + w.minutes)
  }
  return {
    ...state,
    // S5: a day that was ended still counts as planned when working out what was pushed.
    endedDay: undefined,
    tasks: state.tasks
      .filter((t) => t.createdOn <= d)
      .map((t) => ({
        ...t,
        chunks: t.chunks.map((c) => ({
          ...c,
          loggedMin: Math.max(0, c.loggedMin - (laterLog.get(c.id) ?? 0)),
          done: c.done && (c.doneOn === undefined || c.doneOn <= d),
        })),
      })),
    workLog: state.workLog.filter((w) => w.date <= d),
    homeworkDone: state.homeworkDone.filter((h) => h.date <= d),
  }
}

export function rollover(state: AppState, today: ISODate): AppState {
  const last = state.lastRolloverDate
  if (last === undefined) return { ...state, lastRolloverDate: today }
  if (last >= today) return state

  const floor = addDays(today, -MAX_ROLLOVER_DAYS)
  const entries: PushEntry[] = []
  for (let d = last < floor ? floor : last; d < today; d = addDays(d, 1)) {
    const built = buildLifted(stateAsOf(state, d), `${d}T00:00`)
    const day = built.schedule.days[0]
    const byChunk = new Map<string, number>()
    for (const pb of day.blocks) {
      for (const a of pb.allocations) {
        if (a.kind === 'chunk' && a.chunkId) byChunk.set(a.chunkId, (byChunk.get(a.chunkId) ?? 0) + a.minutes)
      }
    }
    for (const [chunkId, minutes] of byChunk) {
      entries.push({ date: d, minutes, chunkId, reason: 'rollover' })
    }
    for (const hw of built.homework.get(d) ?? []) {
      entries.push({ date: d, minutes: hw.minutes, homeworkCourseId: hw.courseId, reason: 'rollover' })
    }
  }
  return { ...state, pushLog: [...state.pushLog, ...entries], lastRolloverDate: today }
}

// ---------- S8: helpers ----------

/** Daily homework from the 7 days before `today` that was pushed by rollover and never checked off. Newest first. */
export function uncheckedHomework(state: AppState, today: ISODate): UncheckedHomework[] {
  const from = addDays(today, -7)
  const courses = new Set(state.courses.map((c) => c.id))
  const done = new Set(state.homeworkDone.map((h) => `${h.date}|${h.courseId}`))
  const found = new Map<string, UncheckedHomework>()
  for (const p of state.pushLog) {
    if (p.reason !== 'rollover' || p.homeworkCourseId === undefined) continue
    if (p.date < from || p.date >= today) continue
    if (!courses.has(p.homeworkCourseId) || done.has(`${p.date}|${p.homeworkCourseId}`)) continue
    const key = `${p.date}|${p.homeworkCourseId}`
    const prev = found.get(key)
    if (prev) prev.minutes += p.minutes
    else found.set(key, { date: p.date, courseId: p.homeworkCourseId, minutes: p.minutes })
  }
  return [...found.values()].sort((a, b) => cmp(b.date, a.date))
}

/** One entry per past date with any work or push logged, newest first. */
export function dayHistory(state: AppState, today: ISODate): DayHistory[] {
  const taskOfChunk = new Map<string, string>()
  for (const t of state.tasks) for (const c of t.chunks) taskOfChunk.set(c.id, t.id)
  const byDate = new Map<ISODate, DayHistory>()
  const entry = (date: ISODate): DayHistory => {
    let e = byDate.get(date)
    if (!e) {
      e = { date, doneMin: 0, pushedMin: 0, plannedMin: 0, pushed: [] }
      byDate.set(date, e)
    }
    return e
  }
  for (const w of state.workLog) {
    if (w.date >= today) continue
    entry(w.date).doneMin += w.minutes
  }
  for (const p of state.pushLog) {
    if (p.date >= today) continue
    const e = entry(p.date)
    e.pushedMin += p.minutes
    const item: DayHistory['pushed'][number] = { minutes: p.minutes }
    if (p.chunkId !== undefined) {
      item.chunkId = p.chunkId
      const taskId = taskOfChunk.get(p.chunkId)
      if (taskId !== undefined) item.taskId = taskId
    }
    if (p.homeworkCourseId !== undefined) item.homeworkCourseId = p.homeworkCourseId
    e.pushed.push(item)
  }
  const out = [...byDate.values()]
  for (const e of out) e.plannedMin = e.doneMin + e.pushedMin
  return out.sort((a, b) => cmp(b.date, a.date))
}

/** Consecutive days, ending yesterday, on which any chunk of the task was pushed (manual or rollover). */
export function pushedDaysInRow(state: AppState, taskId: string, today: ISODate): number {
  const task = state.tasks.find((t) => t.id === taskId)
  if (!task) return 0
  const ids = new Set(task.chunks.map((c) => c.id))
  const days = new Set<ISODate>()
  for (const p of state.pushLog) if (p.chunkId !== undefined && ids.has(p.chunkId)) days.add(p.date)
  let n = 0
  for (let d = addDays(today, -1); days.has(d) && n < MAX_ROLLOVER_DAYS; d = addDays(d, -1)) n++
  return n
}
