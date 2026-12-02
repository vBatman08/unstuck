// The scheduler. Pure and deterministic: no clock, no storage, never mutates its input.
// Rules are numbered as in SPEC.md "Scheduling rules".
import type {
  Allocation,
  AppState,
  Chunk,
  DayPlan,
  ISODate,
  ISODateTime,
  PlannedBlock,
  PushEntry,
  Schedule,
  Task,
  TaskStatus,
  TimeBlock,
} from '../types'
import { addDays, addMinutes, at, clockToMin, dateOf, daysBetween, minutesBetween, weekdayOf } from './time'

const MIN_HORIZON_DAYS = 7
const MAX_HORIZON_DAYS = 120
/** Smallest piece of a chunk the scheduler will place or leave behind, unless it is the whole remainder. */
const MIN_PIECE = 10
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
}

interface Built {
  schedule: Schedule
  /** Homework reserved per date (full daily amount, whether or not it fit). */
  homework: Map<ISODate, Array<{ courseId: string; minutes: number }>>
}

const isUnfinished = (t: Task): boolean => !t.cut && t.chunks.some((c) => !c.done)

function chunkRemaining(c: Chunk): number {
  if (c.done) return 0
  const r = Math.max(0, c.estMin - c.loggedMin)
  return r === 0 ? CHECKOFF_MIN : r
}

function build(state: AppState, now: ISODateTime): Built {
  const today = dateOf(now)

  // Rule 3: horizon.
  const active = state.tasks.filter(isUnfinished)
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
      let usable = Math.max(0, block.minutes - overlap)
      if (i === 0 && loggedLeft > 0) {
        const take = Math.min(loggedLeft, usable)
        usable -= take
        loggedLeft -= take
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
      }
      list.push(slot)
      slots.push(slot)
    }
    daySlots.push(list)
  }

  // Rule 4: daily homework first.
  const homework = new Map<ISODate, Array<{ courseId: string; minutes: number }>>()
  const overflow: number[] = dates.map(() => 0)
  const hwDone = new Set(state.homeworkDone.map((h) => `${h.date}|${h.courseId}`))
  dates.forEach((date, i) => {
    const wd = weekdayOf(date)
    const reserved: Array<{ courseId: string; minutes: number }> = []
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
        })
      }
      overflow[i] += rem
    }
    homework.set(date, reserved)
  })
  for (const slot of slots) slot.cap = slot.free

  // Rule 5: tasks soonest deadline first.
  const ordered = [...active].sort(
    (a, b) =>
      cmp(a.due, b.due) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || cmp(a.title, b.title) || cmp(a.id, b.id),
  )
  const remainingByTask = new Map<string, number>()
  for (const t of ordered) {
    remainingByTask.set(
      t.id,
      t.chunks.reduce((sum, c) => sum + chunkRemaining(c), 0),
    )
  }

  const statuses: Record<string, TaskStatus> = {}
  let totalShortfall = 0
  for (const task of ordered) {
    const remaining = remainingByTask.get(task.id) ?? 0

    // Rule 8: slack.
    let cap = 0
    for (const s of slots) if (s.end <= task.due) cap += s.cap
    let dueBefore = 0
    for (const o of ordered) if (o.due <= task.due) dueBefore += remainingByTask.get(o.id) ?? 0
    const slack = Math.max(0, cap - dueBefore)

    // Rules 6-7: place chunks.
    let shortfall = 0
    let finish: ISODate | undefined
    for (const chunk of task.chunks) {
      const total = chunkRemaining(chunk)
      if (total <= 0) continue
      let r = total
      for (const slot of slots) {
        if (r <= 0) break
        if (slot.free <= 0) continue
        if (slot.end > task.due) continue
        if (chunk.notBefore !== undefined && slot.date < chunk.notBefore) continue
        let p: number
        if (r <= slot.free) {
          p = r
        } else {
          if (slot.free < MIN_PIECE) continue
          p = slot.free
          if (r - p < MIN_PIECE) {
            p = r - MIN_PIECE
            if (p < MIN_PIECE) continue
          }
        }
        slot.free -= p
        r -= p
        slot.allocs.push({ kind: 'chunk', taskId: task.id, chunkId: chunk.id, minutes: p, partial: p < total })
        if (finish === undefined || slot.date > finish) finish = slot.date
      }
      shortfall += r
    }
    totalShortfall += shortfall

    statuses[task.id] = {
      taskId: task.id,
      remainingMin: remaining,
      shortfallMin: shortfall,
      slackMin: slack,
      finishDate: finish,
      bufferDays: finish === undefined ? undefined : daysBetween(finish, dateOf(task.due)),
      minutesToDue: minutesBetween(now, task.due),
      done: false,
    }
  }

  // Tasks that are done or cut still get a status so callers can index by id.
  for (const t of state.tasks) {
    if (statuses[t.id]) continue
    statuses[t.id] = {
      taskId: t.id,
      remainingMin: 0,
      shortfallMin: 0,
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
    return {
      date,
      blocks,
      plannedMin: blocks.reduce((sum, b) => sum + b.allocations.reduce((x, a) => x + a.minutes, 0), 0),
      freeMin: blocks.reduce((sum, b) => sum + b.freeMin, 0),
      homeworkOverflowMin: overflow[i],
    }
  })

  // Rule 9: pushed this week.
  const weekStart = addDays(today, -6)
  const pushed = state.pushLog.reduce(
    (sum, p) => (p.date >= weekStart && p.date <= today ? sum + p.minutes : sum),
    0,
  )

  return {
    schedule: { today, days, tasks: statuses, pushedThisWeekMin: pushed, totalShortfallMin: totalShortfall },
    homework,
  }
}

export function computeSchedule(state: AppState, now: ISODateTime): Schedule {
  return build(state, now).schedule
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
    const built = build(stateAsOf(state, d), `${d}T00:00`)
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
