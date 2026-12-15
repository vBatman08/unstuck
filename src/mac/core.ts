// The planning code the Mac app runs (SPEC Revision 9, section 4). One self-contained script for
// JavaScriptCore: every function takes JSON text and returns JSON text, and never throws (a failure
// is `{"error": "<short text>"}`). `now` is 'YYYY-MM-DDTHH:mm'. Pure: no DOM, no network, no clock.
import {
  completeChunk,
  completeHomework,
  logChunkTime,
  needMoreTime,
  quickAddTime,
} from '../engine/actions'
import { blocksForDate, computeSchedule, rollover } from '../engine/schedule'
import { clockToMin, dateOf, fmtClock, fmtMin, minToClock } from '../engine/time'
import { groupHomework, groupRange } from '../features/items/groupPieces'
import type { PieceEntry } from '../features/items/groupPieces'
import {
  buildPiece,
  flattenAllocations,
  pieceFromChunk,
  pieceMeta,
  pieceName,
  pieceRowTitle,
  planCheckOff,
  planCheckOffAll,
} from '../features/items/pieces'
import type { Piece } from '../features/items/pieces'
import { doneToday, studyTotals } from '../features/today/logic'
import { normalizeState } from '../lib/backup'
import { homeworkLoggedMin } from '../lib/plansync/homework'
import { mergePlans, samePayload, syncPayload } from '../lib/plansync/merge'
import type { AppState, ISODate, ISODateTime, PushEntry, Schedule, TimeBlock, WorkLog } from '../types'
import { courseColor } from './colors'

// ---------- shapes the Swift side sees ----------

/** Which piece a focus session belongs to (the website's FocusTarget, re-declared: that file pulls in React). */
export type SessionTarget = { kind: 'chunk'; chunkId: string } | { kind: 'homework'; courseId: string; date: string }

export interface ViewPiece {
  key: string
  target: SessionTarget
  title: string
  courseName?: string
  color?: { bg: string; fg: string }
  minutes: number
  partial: boolean
  start?: string
  end?: string
  timeLabel?: string
  lengthLabel: string
  dueLabel?: string
  late: boolean
}

export type ViewEntry =
  | { type: 'piece'; piece: ViewPiece }
  | { type: 'group'; key: string; classes: number; minutes: number; timeLabel?: string; pieces: ViewPiece[] }

export interface ViewResult {
  date: ISODate
  ended: boolean
  capacityMin: number
  doneMin: number
  plannedMin: number
  study: { loggedMin: number; totalMin: number }
  entries: ViewEntry[]
  nextKey: string | null
  doneCount: number
  blocks: { id: string; start: string; end: string }[]
}

// ---------- parsing ----------

class Bad extends Error {}

const NOW = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/

function parseJson(x: unknown, what: string): unknown {
  if (typeof x !== 'string') return x
  try {
    return JSON.parse(x)
  } catch {
    throw new Bad(`${what} is not valid JSON.`)
  }
}

function stateOf(x: unknown): AppState {
  const res = normalizeState(parseJson(x, 'The plan'))
  if (!res.ok) throw new Bad(res.error)
  return res.state
}

function nowOf(x: unknown): ISODateTime {
  if (typeof x !== 'string' || !NOW.test(x)) throw new Bad('The time must look like 2026-12-14T16:30.')
  return x
}

function targetOf(x: unknown): SessionTarget | undefined {
  const t = parseJson(x, 'The target')
  if (typeof t !== 'object' || t === null) return undefined
  const r = t as Record<string, unknown>
  if (r.kind === 'chunk' && typeof r.chunkId === 'string' && r.chunkId) return { kind: 'chunk', chunkId: r.chunkId }
  if (r.kind === 'homework' && typeof r.courseId === 'string' && r.courseId && typeof r.date === 'string' && r.date) {
    return { kind: 'homework', courseId: r.courseId, date: r.date }
  }
  return undefined
}

function keysOf(x: unknown): string[] {
  const k = parseJson(x, 'The keys')
  return Array.isArray(k) ? k.filter((s): s is string => typeof s === 'string') : []
}

function minutesOf(x: unknown): number {
  const n = typeof x === 'string' ? Number(x) : x
  return typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0
}

function run(fn: () => unknown): string {
  try {
    return JSON.stringify(fn())
  } catch (e) {
    return JSON.stringify({ error: e instanceof Bad ? e.message : 'Something went wrong.' })
  }
}

/** Same JSON whatever the order of keys. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  if (typeof v === 'object' && v !== null) {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(v) ?? 'null'
}

// ---------- the day, as the website works it out ----------

interface Day {
  state: AppState
  today: ISODate
  schedule: Schedule
  pieces: Piece[]
  ended: boolean
}

/** The schedule the page shows: rollover applied for display only, never kept. */
function dayOf(state: AppState, now: ISODateTime): Day {
  const today = dateOf(now)
  const shown = state.lastRolloverDate === today ? state : rollover(state, today)
  const schedule = computeSchedule(shown, now)
  const plan = schedule.days.find((d) => d.date === today)
  const pieces = flattenAllocations(plan?.blocks ?? []).flatMap((a, i) => buildPiece(state, a, today, i) ?? [])
  return { state, today, schedule, pieces, ended: plan?.ended === true || state.endedDay === today }
}

const matches = (t: SessionTarget, p: Piece): boolean =>
  t.kind === 'chunk' ? p.kind === 'chunk' && p.chunkId === t.chunkId : p.kind === 'homework' && p.courseId === t.courseId && p.date === t.date

function targetOfPiece(p: Piece): SessionTarget {
  return p.kind === 'homework' ? { kind: 'homework', courseId: p.courseId ?? '', date: p.date } : { kind: 'chunk', chunkId: p.chunkId ?? '' }
}

/** The piece for a target: in today's list, else later in the plan, else (an open chunk) a short piece of its own. */
function findPiece(day: Day, t: SessionTarget): Piece | undefined {
  const inToday = day.pieces.find((p) => matches(t, p))
  if (inToday) return inToday
  for (const d of day.schedule.days) {
    if (d.date === day.today) continue
    for (const [i, a] of flattenAllocations(d.blocks).entries()) {
      const p = buildPiece(day.state, a, d.date, i)
      if (p && matches(t, p)) return p
    }
  }
  if (t.kind === 'chunk') {
    const task = day.state.tasks.find((x) => x.chunks.some((c) => c.id === t.chunkId))
    if (task && !task.cut) return pieceFromChunk(day.state, t.chunkId, 15, day.today)
  }
  if (t.kind === 'homework') {
    // A timer that ran past midnight (or an answer given after it): the class still exists and that day's homework is not done.
    const course = day.state.courses.find((c) => c.id === t.courseId)
    const done = day.state.homeworkDone.some((h) => h.courseId === t.courseId && h.date === t.date)
    if (course && !done) {
      const minutes = Math.max(1, course.dailyHomeworkMin || 15)
      return {
        key: `${t.date}|hw:${course.id}|focus`,
        date: t.date,
        kind: 'homework',
        courseId: course.id,
        title: 'Homework',
        courseName: course.name,
        courseColor: course.color,
        minutes,
        partial: false,
        late: false,
        chunkRemainingMin: minutes,
        taskLeftMin: 0,
      }
    }
  }
  return undefined
}

function viewPiece(p: Piece): ViewPiece {
  const m = pieceMeta(p)
  const out: ViewPiece = {
    key: p.key,
    target: targetOfPiece(p),
    title: pieceRowTitle(p),
    minutes: p.minutes,
    partial: p.partial,
    lengthLabel: m.length,
    late: p.late,
  }
  if (p.courseName !== undefined) out.courseName = p.courseName
  if (p.courseColor !== undefined) out.color = courseColor(p.courseColor)
  if (p.start !== undefined) out.start = p.start
  if (p.end !== undefined) out.end = p.end
  if (m.range !== undefined) out.timeLabel = m.range
  const due = m.finishBy ?? m.wasDue
  if (due !== undefined) out.dueLabel = due
  return out
}

function viewEntry(e: PieceEntry): ViewEntry {
  if (e.type === 'piece') return { type: 'piece', piece: viewPiece(e.piece) }
  const range = groupRange(e.pieces)
  const g: ViewEntry = { type: 'group', key: e.key, classes: e.classes, minutes: e.minutes, pieces: e.pieces.map(viewPiece) }
  if (range) g.timeLabel = `${fmtClock(range.start)}-${fmtClock(range.end)}`
  return g
}

// ---------- undo ----------

type Slice = { i: number; e: unknown }[]

type Op =
  | { k: 'chunk'; chunkId: string; date: ISODate; addedMin: number; completed: boolean }
  | { k: 'hw'; courseId: string; date: ISODate; before: HwSlices; after: HwSlices }
  | { k: 'hwlog'; courseId: string; date: ISODate; addedMin: number }
  | { k: 'est'; chunkId: string; addedMin: number }
  | { k: 'day'; date: ISODate; hadEntry: boolean; before: TimeBlock[]; after: TimeBlock[] }

interface HwSlices {
  workLog: Slice
  homeworkDone: Slice
  pushLog: Slice
}

interface Token {
  v: 1
  ops: Op[]
}

const encode = (ops: Op[]): string => JSON.stringify({ v: 1, ops } satisfies Token)

function decode(x: unknown): Op[] {
  const t = parseJson(x, 'The undo token')
  if (typeof t !== 'object' || t === null || (t as Token).v !== 1 || !Array.isArray((t as Token).ops)) throw new Bad('That undo token is not valid.')
  return (t as Token).ops
}

/** Every chunk's loggedMin from the work log (the same rule as the website). */
function syncLogged(state: AppState): AppState {
  const sums = new Map<string, number>()
  for (const w of state.workLog) if (w.chunkId) sums.set(w.chunkId, (sums.get(w.chunkId) ?? 0) + w.minutes)
  return {
    ...state,
    tasks: state.tasks.map((t) => {
      if (t.chunks.every((c) => c.loggedMin === (sums.get(c.id) ?? 0))) return t
      return { ...t, chunks: t.chunks.map((c) => ({ ...c, loggedMin: sums.get(c.id) ?? 0 })) }
    }),
  }
}

const findChunk = (state: AppState, chunkId: string) => {
  for (const task of state.tasks) {
    const chunk = task.chunks.find((c) => c.id === chunkId)
    if (chunk) return { task, chunk }
  }
  return undefined
}

const chunkLogOn = (state: AppState, chunkId: string, date: ISODate): number =>
  state.workLog.reduce((n, w) => (w.chunkId === chunkId && w.date === date ? n + w.minutes : n), 0)

const isHw = (courseId: string, date: ISODate) => (x: { homeworkCourseId?: string; courseId?: string; date: string }) =>
  (x.homeworkCourseId ?? x.courseId) === courseId && x.date === date

function slicesOf(state: AppState, courseId: string, date: ISODate): HwSlices {
  const mine = isHw(courseId, date)
  const pick = <T extends { date: string }>(list: T[], extra: (x: T) => boolean = () => true): Slice =>
    list.flatMap((e, i) => (mine(e as never) && extra(e) ? [{ i, e }] : []))
  return {
    workLog: pick(state.workLog),
    homeworkDone: pick(state.homeworkDone),
    pushLog: pick(state.pushLog, (e) => e.reason === 'manual' && e.homeworkCourseId !== undefined),
  }
}

/** Take out the entries of a slice and put another slice back at the places it came from. */
function swapSlice<T extends { date: string }>(list: T[], remove: T[], put: Slice): T[] {
  const gone = new Set(remove)
  const out = list.filter((e) => !gone.has(e))
  for (const { i, e } of put) out.splice(Math.min(i, out.length), 0, e as T)
  return out
}

const sliceEntries = (s: Slice): unknown[] => s.map((x) => x.e)
const sumMin = (s: Slice): number => s.reduce((n, x) => n + ((x.e as { minutes?: number }).minutes ?? 0), 0)

function undoHw(state: AppState, op: Extract<Op, { k: 'hw' }>): AppState {
  const cur = slicesOf(state, op.courseId, op.date)
  const same = canonical(sliceEntries(cur.workLog)) === canonical(sliceEntries(op.after.workLog)) &&
    canonical(sliceEntries(cur.homeworkDone)) === canonical(sliceEntries(op.after.homeworkDone)) &&
    canonical(sliceEntries(cur.pushLog)) === canonical(sliceEntries(op.after.pushLog))
  const curOf = <T>(s: Slice): T[] => sliceEntries(s) as T[]
  if (same) {
    return {
      ...state,
      workLog: swapSlice(state.workLog, curOf<WorkLog>(cur.workLog), op.before.workLog),
      homeworkDone: swapSlice(state.homeworkDone, curOf(cur.homeworkDone), op.before.homeworkDone),
      pushLog: swapSlice(state.pushLog, curOf<PushEntry>(cur.pushLog), op.before.pushLog),
    }
  }
  if (op.after.workLog.length === 0) {
    // Nothing was logged (a "nothing assigned" check-off): only undo it while that check-off is still there.
    if (canonical(sliceEntries(cur.homeworkDone)) !== canonical(sliceEntries(op.after.homeworkDone))) return state
    return {
      ...state,
      homeworkDone: swapSlice(state.homeworkDone, curOf(cur.homeworkDone), op.before.homeworkDone),
      pushLog: swapSlice(state.pushLog, curOf<PushEntry>(cur.pushLog), op.before.pushLog),
    }
  }
  // Something else changed this class's day since. Take back only this action's own entries; if they
  // are gone (a merge kept the other device's), change nothing.
  const own = curOf<WorkLog>(cur.workLog)
  const matched: WorkLog[] = []
  for (const e of sliceEntries(op.after.workLog)) {
    const hit = own.find((w) => !matched.includes(w) && canonical(w) === canonical(e))
    if (!hit) return state
    matched.push(hit)
  }
  const rest = own.filter((w) => !matched.includes(w))
  const workLog = swapSlice(state.workLog, matched, op.before.workLog)
  if (rest.length === 0) {
    return {
      ...state,
      workLog,
      homeworkDone: swapSlice(state.homeworkDone, curOf(cur.homeworkDone), op.before.homeworkDone),
      pushLog: swapSlice(state.pushLog, curOf<PushEntry>(cur.pushLog), op.before.pushLog),
    }
  }
  const delta = sumMin(op.after.workLog) - sumMin(op.before.workLog)
  return {
    ...state,
    workLog,
    homeworkDone: state.homeworkDone.map((h) =>
      h.courseId === op.courseId && h.date === op.date ? { ...h, loggedMin: Math.max(0, h.loggedMin - delta) } : h,
    ),
  }
}

/** Take out the newest entry of exactly `minutes` for one chunk (or class) on one day. Undefined when this action's entry is no longer there. */
function takeBack(workLog: WorkLog[], minutes: number, own: (w: WorkLog) => boolean): WorkLog[] | undefined {
  if (minutes <= 0) return workLog
  for (let i = workLog.length - 1; i >= 0; i--) {
    if (own(workLog[i]) && workLog[i].minutes === minutes) return [...workLog.slice(0, i), ...workLog.slice(i + 1)]
  }
  return undefined
}

function undoOp(state: AppState, op: Op): AppState {
  switch (op.k) {
    case 'chunk': {
      const log = takeBack(state.workLog, op.addedMin, (w) => w.chunkId === op.chunkId && w.date === op.date)
      if (!log) return state
      let s: AppState = { ...state, workLog: log }
      const found = findChunk(s, op.chunkId)
      if (op.completed && found && found.chunk.done && found.chunk.doneOn === op.date) {
        s = {
          ...s,
          tasks: s.tasks.map((t) => ({
            ...t,
            chunks: t.chunks.map((c) => {
              if (c.id !== op.chunkId) return c
              const { doneOn: _drop, ...rest } = c
              return { ...rest, done: false }
            }),
          })),
        }
      }
      return syncLogged(s)
    }
    case 'hw':
      return undoHw(state, op)
    case 'hwlog':
      return { ...state, workLog: takeBack(state.workLog, op.addedMin, (w) => w.homeworkCourseId === op.courseId && w.date === op.date) ?? state.workLog }
    case 'est':
      return {
        ...state,
        tasks: state.tasks.map((t) => ({
          ...t,
          chunks: t.chunks.map((c) => (c.id === op.chunkId ? { ...c, estMin: Math.max(c.loggedMin, c.estMin - op.addedMin) } : c)),
        })),
      }
    case 'day': {
      const cur = state.dayBlocks[op.date]
      if (cur !== undefined && canonical(cur) === canonical(op.after)) {
        if (op.hadEntry) return { ...state, dayBlocks: { ...state.dayBlocks, [op.date]: op.before } }
        const { [op.date]: _drop, ...rest } = state.dayBlocks
        return { ...state, dayBlocks: rest }
      }
      if (cur === undefined) return state
      const was = new Map(op.before.map((b) => [b.id, b]))
      const blocks = cur.flatMap((b) => {
        const prev = was.get(b.id)
        if (!prev) return op.after.some((a) => a.id === b.id) ? [] : [b]
        const grew = (op.after.find((a) => a.id === b.id)?.minutes ?? prev.minutes) - prev.minutes
        const minutes = b.minutes - Math.max(0, grew)
        return minutes > 0 ? [{ ...b, minutes }] : []
      })
      return { ...state, dayBlocks: { ...state.dayBlocks, [op.date]: blocks } }
    }
  }
}

// ---------- doing things to the plan ----------

/** Log (and maybe finish) a chunk. The op says exactly what changed. */
function chunkWork(state: AppState, chunkId: string, date: ISODate, how: { finish: boolean; minutes?: number }): { state: AppState; ops: Op[] } {
  const found = findChunk(state, chunkId)
  if (!found || found.chunk.done) return { state, ops: [] }
  const next = how.finish
    ? completeChunk(state, { chunkId, date, ...(how.minutes !== undefined ? { minutes: how.minutes } : {}) })
    : logChunkTime(state, { chunkId, minutes: how.minutes ?? 0, date })
  if (next === state) return { state, ops: [] }
  const addedMin = chunkLogOn(next, chunkId, date) - chunkLogOn(state, chunkId, date)
  return { state: next, ops: [{ k: 'chunk', chunkId, date, addedMin, completed: how.finish }] }
}

function homeworkFinish(state: AppState, courseId: string, date: ISODate, minutes: number): { state: AppState; ops: Op[] } {
  const before = slicesOf(state, courseId, date)
  const next = completeHomework(state, { courseId, date, minutes })
  return { state: next, ops: [{ k: 'hw', courseId, date, before, after: slicesOf(next, courseId, date) }] }
}

const totalBlockMin = (state: AppState, date: ISODate): number => blocksForDate(state, date).reduce((n, b) => n + b.minutes, 0)

/** quickAddTime with a record of what changed. Returns the same state when no time could be added. */
function addTime(state: AppState, date: ISODate, minutes: number, now: ISODateTime): { state: AppState; ops: Op[]; added: number } {
  const next = quickAddTime(state, { date, minutes, now })
  const added = totalBlockMin(next, date) - totalBlockMin(state, date)
  if (next === state || added <= 0) return { state, ops: [], added: 0 }
  return {
    state: next,
    added,
    ops: [{ k: 'day', date, hadEntry: state.dayBlocks[date] !== undefined, before: state.dayBlocks[date] ?? [], after: next.dayBlocks[date] ?? [] }],
  }
}

const minutesToday = (day: Day, chunkId: string): number =>
  day.pieces.reduce((n, p) => (p.kind === 'chunk' && p.chunkId === chunkId ? n + p.minutes : n), 0)

// ---------- the exported functions ----------

function normalize(state: string): string {
  return run(() => ({ state: stateOf(state) }))
}

function payload(state: string): string {
  return run(() => ({ state: syncPayload(stateOf(state)) }))
}

function merge(base: string | null, local: string, remote: string): string {
  return run(() => {
    const raw = parseJson(base, 'The base plan')
    const b = raw === null || raw === undefined || raw === '' ? null : stateOf(raw)
    const merged = mergePlans(b, stateOf(local), stateOf(remote))
    const res = normalizeState(merged)
    return { state: res.ok ? res.state : merged }
  })
}

function same(a: string, b: string): string {
  return run(() => ({ same: samePayload(stateOf(a), stateOf(b)) }))
}

function view(state: string, now: string): string {
  return run((): ViewResult => {
    const s = stateOf(state)
    const t = nowOf(now)
    const day = dayOf(s, t)
    const plan = day.schedule.days.find((d) => d.date === day.today)
    const passed = new Set(Object.values(day.schedule.tasks).filter((x) => x.passed).map((x) => x.taskId))
    const loggedToday = s.workLog.reduce((n, w) => (w.date === day.today ? n + w.minutes : n), 0)
    const blocks = plan?.blocks ?? []
    const shown = day.ended ? [] : day.pieces
    return {
      date: day.today,
      ended: day.ended,
      capacityMin: blocks.reduce((n, b) => n + b.usableMin, 0) + loggedToday,
      doneMin: loggedToday,
      plannedMin: plan?.plannedMin ?? 0,
      study: studyTotals(s, passed),
      entries: groupHomework(shown).map(viewEntry),
      nextKey: shown[0]?.key ?? null,
      doneCount: doneToday(s, day.today).length,
      blocks: blocks.map((b) => ({
        id: b.block.id,
        start: b.block.start,
        end: minToClock(Math.min(clockToMin(b.block.start) + b.block.minutes, 24 * 60 - 1)),
      })),
    }
  })
}

function resolve(state: string, now: string, target: string): string {
  return run(() => {
    const s = stateOf(state)
    const t = targetOf(target)
    if (!t) return { piece: null }
    const p = findPiece(dayOf(s, nowOf(now)), t)
    return { piece: p ? viewPiece(p) : null }
  })
}

const ahead = (p: Piece, today: ISODate): string => (p.date > today ? ' Counted as work done today.' : '')

function checkOff(state: string, now: string, keys: string): string {
  return run(() => {
    const s0 = stateOf(state)
    const day = dayOf(s0, nowOf(now))
    const wanted = new Set(keysOf(keys))
    const picked: Piece[] = []
    for (const e of groupHomework(day.ended ? [] : day.pieces)) {
      if (e.type === 'piece') {
        if (wanted.has(e.key)) picked.push(e.piece)
      } else if (wanted.has(e.key)) {
        picked.push(...e.pieces)
      } else {
        picked.push(...e.pieces.filter((p) => wanted.has(p.key)))
      }
    }
    const pieces = [...new Map(picked.map((p) => [p.key, p])).values()]
    if (pieces.length === 0) return { state: s0, undo: encode([]), message: 'Nothing to check off.' }

    let s = s0
    const ops: Op[] = []
    const lines: string[] = []
    let logged = 0
    const homework = pieces.filter((p) => p.kind === 'homework')
    const hwDone = planCheckOffAll(homework, day.today).map((d) => ({ ...d, minutes: d.minutes + homeworkLoggedMin(s0, d.courseId, d.date) }))
    for (const d of hwDone) {
      const r = homeworkFinish(s, d.courseId, d.date, d.minutes)
      s = r.state
      ops.push(...r.ops)
      logged += d.minutes
    }
    for (const p of pieces) {
      if (p.kind === 'homework') continue
      const plan = planCheckOff(p, day.today)
      if (!plan || plan.type === 'completeHomework') continue
      const r = chunkWork(s, plan.chunkId, day.today, plan.type === 'completeChunk' ? { finish: true } : { finish: false, minutes: plan.minutes })
      s = r.state
      ops.push(...r.ops)
      if (r.ops.length === 0) continue
      const m = r.ops[0].k === 'chunk' ? r.ops[0].addedMin : 0
      logged += m
      lines.push(plan.type === 'completeChunk' ? `Finished ${pieceName(p)}.` : `Logged ${fmtMin(plan.minutes)} on ${pieceName(p)}.`)
    }
    if (ops.length === 0) return { state: s0, undo: encode([]), message: 'Nothing to check off.' }

    let message: string
    if (pieces.length === 1 && homework.length === 1) {
      const m = hwDone[0]?.minutes ?? 0
      message = `Checked off ${pieceName(pieces[0])}${m > 0 ? `, ${fmtMin(m)} logged` : ''}.${ahead(pieces[0], day.today)}`
    } else if (pieces.length === 1) {
      message = `${lines[0] ?? 'Nothing to check off.'}${ahead(pieces[0], day.today)}`
    } else if (homework.length === pieces.length) {
      const total = hwDone.reduce((n, d) => n + d.minutes, 0)
      message = `Checked off homework for ${hwDone.length} ${hwDone.length === 1 ? 'class' : 'classes'}${total > 0 ? `, ${fmtMin(total)} logged` : ''}.${ahead(pieces[0], day.today)}`
    } else {
      message = `Checked off ${pieces.length} items${logged > 0 ? `, ${fmtMin(logged)} logged` : ''}.`
    }
    return { state: s, undo: encode(ops), message }
  })
}

function undo(state: string, undoToken: string): string {
  return run(() => {
    const ops = decode(undoToken)
    let s = stateOf(state)
    for (let i = ops.length - 1; i >= 0; i--) s = undoOp(s, ops[i])
    return { state: s }
  })
}

function finish(state: string, now: string, target: string, minutes: number): string {
  return run(() => {
    const s0 = stateOf(state)
    const day = dayOf(s0, nowOf(now))
    const t = targetOf(target)
    const piece = t ? findPiece(day, t) : undefined
    const m = minutesOf(minutes)
    const none = { state: s0, undo: encode([]), message: 'Nothing to finish.' }
    if (!t || !piece) return none
    if (t.kind === 'homework') {
      const total = m + homeworkLoggedMin(s0, t.courseId, t.date)
      const r = homeworkFinish(s0, t.courseId, t.date, total)
      return { state: r.state, undo: encode(r.ops), message: `Checked off ${pieceName(piece)}${total > 0 ? `, ${fmtMin(total)} logged` : ''}.${ahead(piece, day.today)}` }
    }
    const r = chunkWork(s0, t.chunkId, day.today, { finish: true, minutes: m })
    if (r.ops.length === 0) return none
    return { state: r.state, undo: encode(r.ops), message: `Finished ${pieceName(piece)}${m > 0 ? `, ${fmtMin(m)} logged` : ''}.${ahead(piece, day.today)}` }
  })
}

function notFinished(state: string, now: string, target: string, minutes: number, extendMin: number): string {
  return run(() => {
    const s0 = stateOf(state)
    const t0 = nowOf(now)
    const day = dayOf(s0, t0)
    const t = targetOf(target)
    const piece = t ? findPiece(day, t) : undefined
    const m = minutesOf(minutes)
    const extend = minutesOf(extendMin)
    const none = { state: s0, undo: encode([]), loggedMin: 0, carryMin: 0, message: 'Nothing to update.' }
    if (!t || !piece) return none
    const name = pieceName(piece)

    if (t.kind === 'homework') {
      const planned = day.pieces.reduce((n, p) => (matches(t, p) ? n + p.minutes : n), 0)
      const open = extend > 0 ? extend : 5
      const logged = Math.max(0, Math.min(m, planned - open))
      const carry = m - logged
      if (logged === 0) {
        return { ...none, carryMin: carry, message: carry > 0 ? `Nothing logged yet on ${name}. ${fmtMin(carry)} is saved for when you finish.` : none.message }
      }
      const s = { ...s0, workLog: [...s0.workLog, { date: t.date, minutes: logged, homeworkCourseId: t.courseId }] }
      const left = planned - logged
      return {
        state: s,
        undo: encode([{ k: 'hwlog', courseId: t.courseId, date: t.date, addedMin: logged }]),
        loggedMin: logged,
        carryMin: carry,
        message: `Logged ${fmtMin(logged)} on ${name}. ${fmtMin(left)} still open today.${carry > 0 ? ` ${fmtMin(carry)} is saved for when you finish.` : ''}`,
      }
    }

    const found = findChunk(s0, t.chunkId)
    if (!found || found.chunk.done) return none
    let s = s0
    const ops: Op[] = []
    let logged = 0
    if (m > 0) {
      const r = chunkWork(s, t.chunkId, day.today, { finish: false, minutes: m })
      s = r.state
      ops.push(...r.ops)
      logged = m
    }
    const rem = (): number => {
      const c = findChunk(s, t.chunkId)?.chunk
      return c ? Math.max(0, c.estMin - c.loggedMin) : 0
    }
    // No extra time asked for: keep what is left (at least 5 minutes, the shortest piece). Only when the planned
    // time is used up does the task get 10 more, because it would leave today's list otherwise.
    const want = extend > 0 ? extend : rem() === 0 ? 10 : Math.max(5, rem())
    let extra = 0
    if (rem() < want) {
      extra = want - rem()
      s = needMoreTime(s, { chunkId: t.chunkId, minutes: extra })
      ops.push({ k: 'est', chunkId: t.chunkId, addedMin: extra })
    }
    // Does the open time still fit in today? If not, make room in today's study time.
    let added = 0
    let noRoom = false
    const task = found.task
    const later = (found.chunk.notBefore ?? '') > day.today || (task.startOn ?? '') > day.today
    if (!day.ended && !task.cut && !later) {
      // Only for time that was just added: stopping early must not pull the rest of a long task into today.
      const need = extend > 0 || extra > 0 ? Math.min(want, rem()) : 0
      const have = minutesToday(dayOf(s, t0), t.chunkId)
      if (have < need) {
        const r = addTime(s, day.today, need - have, t0)
        s = r.state
        ops.push(...r.ops)
        added = r.added
        noRoom = r.added === 0
      }
    }
    const parts = [m > 0 ? `Logged ${fmtMin(m)} on ${name}.` : `Nothing logged on ${name}.`]
    if (extra > 0) parts.push(`${fmtMin(extra)} more added to it.`)
    if (added > 0) parts.push(`Added ${fmtMin(added)} to today.`)
    if (noRoom) parts.push('There was no room to add time today.')
    return { state: s, undo: encode(ops), loggedMin: logged, carryMin: 0, message: parts.join(' ') }
  })
}

const core = { normalize, payload, merge, same, view, resolve, checkOff, undo, finish, notFinished }
;(globalThis as Record<string, unknown>).UnstuckCore = core

export { core }
export { normalize, payload, merge, same, view, resolve, checkOff, undo, finish, notFinished }
