// Three-way merge of two copies of the plan (SPEC Revision 9, section 2). Pure: no React, no zustand, no store,
// no window, no localStorage. The Mac app bundles this file and runs it inside JavaScriptCore.
import type {
  AppState,
  Chunk,
  Course,
  HomeworkDone,
  ISODate,
  PushEntry,
  Settings,
  Task,
  TimeBlock,
  WorkLog,
} from '../../types'

type Rec = Record<string, unknown>
const isObj = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x)

// ---------- equality ----------

function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon)
  if (isObj(v)) {
    const out: Rec = {}
    for (const k of Object.keys(v).sort()) if (v[k] !== undefined) out[k] = canon(v[k])
    return out
  }
  return v
}
/** Stable text for a value: key order and undefined fields do not matter. */
const key = (v: unknown): string => JSON.stringify(canon(v)) ?? 'undefined'
const eq = (a: unknown, b: unknown): boolean => a === b || key(a) === key(b)

// ---------- what is never synced ----------

/** The state without the fields that stay on each device: settings.theme, settings.supporter, feeds[].url. */
export function syncPayload(state: AppState): AppState {
  const { theme: _theme, supporter: _supporter, ...settings } = state.settings
  return {
    ...state,
    settings: settings as unknown as Settings,
    feeds: state.feeds.map((f) => {
      const { url: _url, ...rest } = f
      return rest
    }),
  }
}

/** Stable text of the part of a state that syncs. Two states with the same text have nothing to send each other. */
export const payloadKey = (state: AppState): string => key(syncPayload(state))
export const samePayload = (a: AppState, b: AppState): boolean => payloadKey(a) === payloadKey(b)

// ---------- generic pieces ----------

/** One value: a side that did not change takes the other side's; changed on both, remote wins. */
function mergeAny(b: unknown, l: unknown, r: unknown): unknown {
  if (eq(l, r)) return r
  if (eq(l, b)) return r
  if (eq(r, b)) return l
  if (isObj(l) && isObj(r) && (b === undefined || isObj(b))) return mergeObj(b as Rec | undefined, l, r, {})
  return r
}

type Special = (b: unknown, l: unknown, r: unknown) => unknown

function mergeObj(b: Rec | undefined, l: Rec, r: Rec, special: Record<string, Special>): Rec {
  const out: Rec = {}
  const keys = new Set([...Object.keys(r), ...Object.keys(l), ...(b ? Object.keys(b) : [])])
  for (const k of keys) {
    const s = special[k]
    const v = s ? s(b?.[k], l[k], r[k]) : mergeAny(b?.[k], l[k], r[k])
    if (v !== undefined) out[k] = v
  }
  return out
}

interface ListOpts<T> {
  keyOf: (t: T) => string
  mergeItem: (b: T | undefined, l: T, r: T) => T
  /** Applied only when the lists really had to be combined. */
  sort?: (a: T, b: T) => number
}

/**
 * Lists of things with ids. Matched by id; each pair merged. Deleted on one side and unchanged on the other: deleted.
 * Deleted on one side and changed on the other: kept. Order: remote's, then local additions; a reorder made
 * on this side only (the other side kept the old order) is kept.
 */
function mergeList<T>(b: T[] | undefined, l: T[], r: T[], o: ListOpts<T>): T[] {
  if (eq(l, r)) return r
  if (b && eq(l, b)) return r
  if (b && eq(r, b)) return l
  const bm = new Map((b ?? []).map((t) => [o.keyOf(t), t]))
  const lm = new Map(l.map((t) => [o.keyOf(t), t]))
  const rm = new Map(r.map((t) => [o.keyOf(t), t]))
  const out: T[] = []
  for (const t of r) {
    const id = o.keyOf(t)
    const lt = lm.get(id)
    const bt = bm.get(id)
    if (lt !== undefined) out.push(o.mergeItem(bt, lt, t))
    else if (bt !== undefined && eq(bt, t)) continue // local deleted it, remote left it alone
    else out.push(t)
  }
  for (const t of l) {
    const id = o.keyOf(t)
    if (rm.has(id)) continue
    const bt = bm.get(id)
    if (bt !== undefined && eq(bt, t)) continue // remote deleted it, local left it alone
    out.push(t)
  }
  // Items on both sides and in the base keep this side's order when only this side reordered.
  const common = new Set([...bm.keys()].filter((id) => lm.has(id) && rm.has(id)))
  const orderOf = (list: T[]) => list.map(o.keyOf).filter((id) => common.has(id))
  const bo = orderOf(b ?? [])
  if (common.size > 1 && eq(orderOf(r), bo) && !eq(orderOf(l), bo)) {
    const lo = orderOf(l)
    const mergedById = new Map(out.map((t) => [o.keyOf(t), t]))
    const slots: number[] = []
    out.forEach((t, n) => {
      if (common.has(o.keyOf(t))) slots.push(n)
    })
    slots.forEach((slot, n) => {
      out[slot] = mergedById.get(lo[n])!
    })
  }
  return o.sort ? [...out].sort(o.sort) : out
}

const byId = <T extends { id: string }>(t: T): string => t.id

function listOf<T extends { id: string }>(b: T[] | undefined, l: T[], r: T[], item?: (b: T | undefined, l: T, r: T) => T): T[] {
  return mergeList(b, l, r, {
    keyOf: byId,
    mergeItem: item ?? ((bi, li, ri) => mergeObj(bi as Rec | undefined, li as unknown as Rec, ri as unknown as Rec, {}) as unknown as T),
  })
}

const asList = <T>(v: unknown): T[] | undefined => (Array.isArray(v) ? (v as T[]) : undefined)

/** A list field of an item (chunks, prepRules). */
function listField<T extends { id: string }>(item?: (b: T | undefined, l: T, r: T) => T): Special {
  return (b, l, r) => {
    const bl = asList<T>(b)
    const ll = asList<T>(l)
    const rl = asList<T>(r)
    if (ll === undefined || rl === undefined) return mergeAny(b, l, r)
    return listOf(bl, ll, rl, item)
  }
}

// ---------- items ----------

const mergeChunk = (b: Chunk | undefined, l: Chunk, r: Chunk): Chunk => {
  if (eq(l, r)) return r
  if (b && eq(l, b)) return r
  if (b && eq(r, b)) return l
  const strip = (c: Chunk | undefined): Rec | undefined => {
    if (!c) return undefined
    const { done: _d, doneOn: _o, ...rest } = c
    return rest
  }
  const rest = mergeObj(strip(b), strip(l)!, strip(r)!, {})
  // done and doneOn move together.
  const pair = (c: Chunk | undefined) => (c ? { done: c.done, doneOn: c.doneOn } : undefined)
  const p = mergeAny(pair(b), pair(l), pair(r)) as { done: boolean; doneOn?: ISODate }
  const out = { ...rest, done: p.done } as unknown as Chunk
  if (p.doneOn !== undefined) out.doneOn = p.doneOn
  return out
}

const mergeTask = (b: Task | undefined, l: Task, r: Task): Task => {
  if (eq(l, r)) return r
  if (b && eq(l, b)) return r
  if (b && eq(r, b)) return l
  return mergeObj(b as unknown as Rec | undefined, l as unknown as Rec, r as unknown as Rec, {
    chunks: listField<Chunk>(mergeChunk),
  }) as unknown as Task
}

const mergeCourse = (b: Course | undefined, l: Course, r: Course): Course => {
  if (eq(l, r)) return r
  if (b && eq(l, b)) return r
  if (b && eq(r, b)) return l
  return mergeObj(b as unknown as Rec | undefined, l as unknown as Rec, r as unknown as Rec, {
    prepRules: listField(),
  }) as unknown as Course
}

// ---------- sets of strings ----------

function mergeStrings(b: string[], l: string[], r: string[]): string[] {
  if (eq(l, r)) return r
  if (eq(l, b)) return r
  if (eq(r, b)) return l
  const bs = new Set(b)
  const ls = new Set(l)
  const rs = new Set(r)
  const out = r.filter((s) => ls.has(s) || !bs.has(s)) // dropped only if local removed it
  for (const s of l) if (!rs.has(s) && !bs.has(s)) out.push(s) // added locally stays
  return out
}

// ---------- day blocks ----------

const byStart = (a: TimeBlock, b: TimeBlock) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0)

function mergeDayBlocks(
  b: Record<ISODate, TimeBlock[]>,
  l: Record<ISODate, TimeBlock[]>,
  r: Record<ISODate, TimeBlock[]>,
): Record<ISODate, TimeBlock[]> {
  if (eq(l, r)) return r
  if (eq(l, b)) return r
  if (eq(r, b)) return l
  const out: Record<ISODate, TimeBlock[]> = {}
  const dates = new Set([...Object.keys(r), ...Object.keys(l)])
  for (const d of dates) {
    const bl = b[d]
    const ll = l[d]
    const rl = r[d]
    let v: TimeBlock[] | undefined
    if (eq(ll, rl)) v = rl
    else if (eq(ll, bl)) v = rl
    else if (eq(rl, bl)) v = ll
    else if (ll === undefined || rl === undefined) v = ll ?? rl // reset on one side, changed on the other: kept
    else v = mergeList(bl ?? [], ll, rl, { keyOf: byId, mergeItem: (bi, li, ri) => mergeObj(bi as unknown as Rec | undefined, li as unknown as Rec, ri as unknown as Rec, {}) as unknown as TimeBlock, sort: byStart })
    if (v !== undefined) out[d] = v
  }
  return out
}

// ---------- work log ----------

const logKey = (w: { date: ISODate; chunkId?: string; homeworkCourseId?: string }): string =>
  `${w.date}|${w.chunkId !== undefined ? 'c:' + w.chunkId : w.homeworkCourseId !== undefined ? 'h:' + w.homeworkCourseId : '?'}`
const hwKey = (h: { date: ISODate; courseId: string }): string => `${h.date}|h:${h.courseId}`

function totals(log: WorkLog[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const w of log) m.set(logKey(w), (m.get(logKey(w)) ?? 0) + w.minutes)
  return m
}
const get = (m: Map<string, number>, k: string) => m.get(k) ?? 0

function chunkMap(tasks: Task[]): Map<string, Chunk> {
  const m = new Map<string, Chunk>()
  for (const t of tasks) for (const c of t.chunks) m.set(c.id, c)
  return m
}

interface LogMerge {
  workLog: WorkLog[]
  /** Chunks both sides finished: the side whose log was kept ('l' or 'r'). */
  chosenChunk: Map<string, 'l' | 'r'>
  /** Homework (date|class) both sides finished: the side kept. */
  chosenHw: Map<string, 'l' | 'r'>
  /** Keys whose log is not simply the remote's. */
  changed: Set<string>
}

function mergeWorkLog(b: AppState, l: AppState, r: AppState): LogMerge {
  const bt = totals(b.workLog)
  const lt = totals(l.workLog)
  const rt = totals(r.workLog)
  const bc = chunkMap(b.tasks)
  const lc = chunkMap(l.tasks)
  const rc = chunkMap(r.tasks)

  // Finished on both sides since the base: keep the side with more logged, never add the two.
  const chosenChunk = new Map<string, 'l' | 'r'>()
  const chunkTotal = (m: Map<string, number>, id: string) => {
    let n = 0
    for (const [k, v] of m) if (k.endsWith(`|c:${id}`)) n += v
    return n
  }
  for (const [id, lch] of lc) {
    const rch = rc.get(id)
    if (!rch || !lch.done || !rch.done || bc.get(id)?.done === true) continue
    const lsum = chunkTotal(lt, id)
    const rsum = chunkTotal(rt, id)
    chosenChunk.set(id, lsum > rsum ? 'l' : 'r')
  }
  const chosenHw = new Map<string, 'l' | 'r'>()
  const hwSet = (s: AppState) => new Set(s.homeworkDone.map(hwKey))
  const bh = hwSet(b)
  const lh = hwSet(l)
  const rh = hwSet(r)
  for (const k of lh) {
    if (!rh.has(k) || bh.has(k)) continue
    const lv = get(lt, k)
    const rv = get(rt, k)
    chosenHw.set(k, lv > rv ? 'l' : 'r')
  }

  const sourceOf = (k: string): 'l' | 'r' | undefined => {
    const m = /^[^|]*\|c:(.*)$/.exec(k)
    return (m ? chosenChunk.get(m[1]) : undefined) ?? chosenHw.get(k)
  }
  const entriesOf = (log: WorkLog[], k: string) => log.filter((w) => logKey(w) === k)
  const changed = new Set<string>()

  /** 'remote' = the remote's entries as they are; otherwise the list to put in their place. */
  const planOf = (k: string): 'remote' | WorkLog[] => {
    const pick = sourceOf(k)
    if (pick === 'r') return 'remote'
    if (pick === 'l') {
      changed.add(k)
      return entriesOf(l.workLog, k)
    }
    const tl = get(lt, k)
    const tr = get(rt, k)
    const tb = get(bt, k)
    // Equal minutes on both sides are two real sessions (the save/answer problem is the client's job): they add.
    if (tl === tb) return 'remote'
    changed.add(k)
    if (tr === tb) return entriesOf(l.workLog, k)
    const sum = Math.max(0, tr + tl - tb)
    if (sum === 0) return []
    const sample = (entriesOf(r.workLog, k)[0] ?? entriesOf(l.workLog, k)[0]) as WorkLog | undefined
    const [date] = k.split('|')
    const one: WorkLog = { date, minutes: sum }
    if (sample?.chunkId !== undefined) one.chunkId = sample.chunkId
    else if (sample?.homeworkCourseId !== undefined) one.homeworkCourseId = sample.homeworkCourseId
    else {
      const t = /^[^|]*\|([ch]):(.*)$/.exec(k)
      if (t?.[1] === 'c') one.chunkId = t[2]
      else if (t?.[1] === 'h') one.homeworkCourseId = t[2]
    }
    return [one]
  }

  const plans = new Map<string, 'remote' | WorkLog[]>()
  const planFor = (k: string) => {
    let p = plans.get(k)
    if (p === undefined) {
      p = planOf(k)
      plans.set(k, p)
    }
    return p
  }
  const out: WorkLog[] = []
  const done = new Set<string>()
  for (const w of r.workLog) {
    const k = logKey(w)
    const p = planFor(k)
    if (p === 'remote') out.push(w)
    else if (!done.has(k)) out.push(...p)
    done.add(k)
  }
  for (const w of l.workLog) {
    const k = logKey(w)
    if (done.has(k)) continue
    done.add(k)
    const p = planFor(k)
    if (p !== 'remote') out.push(...p)
  }
  // Nothing new on the remote side: this side's log as it is (keeps its order).
  const remoteChose = [...chosenChunk.values(), ...chosenHw.values()].includes('r')
  if (!remoteChose && eq(r.workLog, b.workLog)) return { workLog: l.workLog, chosenChunk, chosenHw, changed }
  return { workLog: out, chosenChunk, chosenHw, changed }
}

// ---------- homework check-offs ----------

function mergeHomeworkDone(
  b: HomeworkDone[],
  l: HomeworkDone[],
  r: HomeworkDone[],
  log: LogMerge,
  merged: WorkLog[],
): HomeworkDone[] {
  const out = mergeList(b, l, r, {
    keyOf: hwKey,
    mergeItem: (bi, li, ri) =>
      log.chosenHw.get(hwKey(ri)) === 'l' ? li : (mergeAny(bi, li, ri) as HomeworkDone),
  })
  // Where the minutes were combined, the check-off shows the combined total.
  const sums = totals(merged)
  return out.map((h) => {
    const k = hwKey(h)
    if (!log.changed.has(k)) return h
    const n = get(sums, k)
    return n > 0 && n !== h.loggedMin ? { ...h, loggedMin: n } : h
  })
}

// ---------- push log ----------

const pushKey = (e: PushEntry): string => key(e)
const pushItem = (e: PushEntry): string => `${e.reason}|${e.date}|${e.chunkId ?? ''}|${e.homeworkCourseId ?? ''}`

function counts(list: PushEntry[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const e of list) m.set(pushKey(e), (m.get(pushKey(e)) ?? 0) + 1)
  return m
}

function mergePushLog(b: PushEntry[], l: PushEntry[], r: PushEntry[]): PushEntry[] {
  if (eq(l, r)) return r
  if (eq(l, b)) return r
  if (eq(r, b)) return l
  const bc = counts(b)
  const lc = counts(l)
  const rc = counts(r)
  const want = (k: string): number => {
    const cl = get(lc, k)
    const cr = get(rc, k)
    const cb = get(bc, k)
    if (cl === cr || cl === cb) return cr
    if (cr === cb) return cl
    return Math.max(0, cr + cl - cb)
  }
  const out: PushEntry[] = []
  const emitted = new Map<string, number>()
  const taken = new Set<string>()
  for (const e of r) {
    const k = pushKey(e)
    if ((emitted.get(k) ?? 0) >= want(k)) continue
    emitted.set(k, (emitted.get(k) ?? 0) + 1)
    taken.add(pushItem(e))
    out.push(e)
  }
  // Local additions. The same push for the same day and item (a rollover run on both sides) counts once.
  for (const e of l) {
    const k = pushKey(e)
    if ((emitted.get(k) ?? 0) >= want(k)) continue
    if (taken.has(pushItem(e))) continue
    emitted.set(k, (emitted.get(k) ?? 0) + 1)
    taken.add(pushItem(e))
    out.push(e)
  }
  return out
}

// ---------- the whole plan ----------

/** Put back the fields that never leave this device. */
function withLocalOnly(result: AppState, local: AppState): AppState {
  const settings = { ...result.settings } as unknown as Rec
  const ls = local.settings as unknown as Rec
  for (const k of ['theme', 'supporter']) {
    if (ls[k] !== undefined) settings[k] = ls[k]
  }
  const urls = new Map(local.feeds.map((f) => [f.id, f.url]))
  return {
    ...result,
    settings: settings as unknown as Settings,
    feeds: result.feeds.map((f) => {
      const url = urls.get(f.id)
      return url !== undefined ? { ...f, url } : f
    }),
  }
}

/** Every chunk's loggedMin is the sum of its log entries. Only chunks that differ are touched. */
function syncLogged(state: AppState): AppState {
  const sums = new Map<string, number>()
  for (const w of state.workLog) if (w.chunkId !== undefined) sums.set(w.chunkId, (sums.get(w.chunkId) ?? 0) + w.minutes)
  let any = false
  const tasks = state.tasks.map((t) => {
    if (t.chunks.every((c) => c.loggedMin === (sums.get(c.id) ?? 0))) return t
    any = true
    return { ...t, chunks: t.chunks.map((c) => (c.loggedMin === (sums.get(c.id) ?? 0) ? c : { ...c, loggedMin: sums.get(c.id) ?? 0 })) }
  })
  return any ? { ...state, tasks } : state
}

const laterDate = (a: ISODate | undefined, b: ISODate | undefined): ISODate | undefined =>
  a === undefined ? b : b === undefined ? a : a > b ? a : b

/**
 * Three-way merge. `base` is the last copy both sides agreed on (null if there is none: the result is then the
 * remote copy). Never reads or writes anything outside its arguments.
 */
export function mergePlans(base: AppState | null, local: AppState, remote: AppState): AppState {
  if (base === null) return withLocalOnly(syncPayload(remote), local)
  const b = syncPayload(base)
  const l = syncPayload(local)
  const r = syncPayload(remote)

  const log = mergeWorkLog(b, l, r)
  const tasks = mergeList(b.tasks, l.tasks, r.tasks, { keyOf: byId, mergeItem: mergeTask }).map((t) => {
    // A chunk finished on both sides follows the side whose log was kept.
    if (!t.chunks.some((c) => log.chosenChunk.get(c.id) === 'l')) return t
    const lc = chunkMap(l.tasks)
    return {
      ...t,
      chunks: t.chunks.map((c) => {
        if (log.chosenChunk.get(c.id) !== 'l') return c
        const from = lc.get(c.id)!
        const { doneOn: _drop, ...rest } = c
        return { ...rest, done: from.done, ...(from.doneOn !== undefined ? { doneOn: from.doneOn } : {}) }
      }),
    }
  })

  const merged: AppState = {
    ...r,
    courses: mergeList(b.courses, l.courses, r.courses, { keyOf: byId, mergeItem: mergeCourse }),
    tasks,
    dayBlocks: mergeDayBlocks(b.dayBlocks, l.dayBlocks, r.dayBlocks),
    weeklyBlocks: listOf(b.weeklyBlocks, l.weeklyBlocks, r.weeklyBlocks),
    busy: listOf(b.busy, l.busy, r.busy),
    feeds: listOf(b.feeds, l.feeds, r.feeds),
    workLog: log.workLog,
    homeworkDone: mergeHomeworkDone(b.homeworkDone, l.homeworkDone, r.homeworkDone, log, log.workLog),
    pushLog: mergePushLog(b.pushLog, l.pushLog, r.pushLog),
    ignoredUids: mergeStrings(b.ignoredUids, l.ignoredUids, r.ignoredUids),
    settings: mergeAny(b.settings, l.settings, r.settings) as Settings,
  }
  const rest: Rec = merged as unknown as Rec
  const endedDay = mergeAny(b.endedDay, l.endedDay, r.endedDay) as ISODate | undefined
  if (endedDay === undefined) delete rest.endedDay
  else merged.endedDay = endedDay
  const lastRollover = laterDate(l.lastRolloverDate, r.lastRolloverDate)
  if (lastRollover === undefined) delete rest.lastRolloverDate
  else merged.lastRolloverDate = lastRollover
  return withLocalOnly(syncLogged(merged), local)
}
