// Pure reducers for every user action. Each is (state, payload) => state and never mutates
// its input. Dates always arrive in the payload; nothing here reads the clock.
import type {
  AppState,
  CalendarFeed,
  BusyEvent,
  Chunk,
  ClockTime,
  Course,
  EarlyDueRule,
  ImportCandidate,
  ISODate,
  ISODateTime,
  Settings,
  Task,
  TaskKind,
  TimeBlock,
  WeeklyBlock,
} from '../types'
import { applyEarlyDueRule, chunksForEstimate, shiftDue as shiftDueDate } from './bulk'
import { initialState } from './initial'
import { addDays, clockToMin, dateOf, minToClock, newId, timeOf, weekdayOf } from './time'

type ShiftUnit = Parameters<typeof shiftDueDate>[2]

const DAY_END = 23 * 60 + 59

// ---------- helpers ----------

/** Recompute every chunk's loggedMin from the work log (the invariant). */
function syncLogged(state: AppState): AppState {
  const sums = new Map<string, number>()
  for (const w of state.workLog) {
    if (w.chunkId) sums.set(w.chunkId, (sums.get(w.chunkId) ?? 0) + w.minutes)
  }
  let changed = false
  const tasks = state.tasks.map((t) => {
    let tChanged = false
    const chunks = t.chunks.map((c) => {
      const v = sums.get(c.id) ?? 0
      if (c.loggedMin === v) return c
      tChanged = true
      return { ...c, loggedMin: v }
    })
    if (!tChanged) return t
    changed = true
    return { ...t, chunks }
  })
  return changed ? { ...state, tasks } : state
}

function mapTask(state: AppState, id: string, fn: (t: Task) => Task): AppState {
  let found = false
  const tasks = state.tasks.map((t) => {
    if (t.id !== id) return t
    found = true
    return fn(t)
  })
  return found ? { ...state, tasks } : state
}

function findChunk(state: AppState, chunkId: string): { task: Task; chunk: Chunk } | undefined {
  for (const task of state.tasks) {
    const chunk = task.chunks.find((c) => c.id === chunkId)
    if (chunk) return { task, chunk }
  }
  return undefined
}

function mapChunk(state: AppState, chunkId: string, fn: (c: Chunk) => Chunk): AppState {
  return {
    ...state,
    tasks: state.tasks.map((t) =>
      t.chunks.some((c) => c.id === chunkId)
        ? { ...t, chunks: t.chunks.map((c) => (c.id === chunkId ? fn(c) : c)) }
        : t,
    ),
  }
}

const remaining = (c: Chunk) => Math.max(0, c.estMin - c.loggedMin)

function validClock(t: ClockTime): boolean {
  return /^\d{2}:\d{2}$/.test(t) && clockToMin(t) <= DAY_END && Number(t.slice(3)) < 60
}

// ---------- courses ----------

export function addCourse(state: AppState, course: Course): AppState {
  return { ...state, courses: [...state.courses, course] }
}

export function updateCourse(state: AppState, p: { id: string; patch: Partial<Omit<Course, 'id'>> }): AppState {
  return { ...state, courses: state.courses.map((c) => (c.id === p.id ? { ...c, ...p.patch, id: c.id } : c)) }
}

export function deleteCourse(state: AppState, p: { id: string }): AppState {
  return {
    ...state,
    courses: state.courses.filter((c) => c.id !== p.id),
    tasks: state.tasks.map((t) => {
      if (t.courseId !== p.id) return t
      const { courseId: _drop, ...rest } = t
      return rest
    }),
  }
}

// ---------- tasks and chunks ----------

export function addTasks(state: AppState, tasks: Task[]): AppState {
  const filled = tasks.map((t) =>
    t.source.type === 'manual' && t.maxPerDayMin === undefined ? { ...t, maxPerDayMin: defaultMaxPerDay(t.kind) } : t,
  )
  return syncLogged({ ...state, tasks: [...state.tasks, ...filled] })
}

export function updateTask(state: AppState, p: { id: string; patch: Partial<Omit<Task, 'id' | 'chunks'>> }): AppState {
  return mapTask(state, p.id, (t) => ({ ...t, ...p.patch, id: t.id }))
}

export function deleteTask(state: AppState, p: { id: string }): AppState {
  return { ...state, tasks: state.tasks.filter((t) => t.id !== p.id) }
}

export function setTaskCut(state: AppState, p: { id: string; cut: boolean }): AppState {
  return mapTask(state, p.id, (t) => {
    if (p.cut) return { ...t, cut: true }
    const { cut: _drop, ...rest } = t
    return rest
  })
}

export function addChunk(state: AppState, p: { taskId: string; chunk: Chunk }): AppState {
  return syncLogged(mapTask(state, p.taskId, (t) => ({ ...t, chunks: [...t.chunks, p.chunk] })))
}

export function updateChunk(
  state: AppState,
  p: { taskId: string; chunkId: string; patch: Partial<Omit<Chunk, 'id' | 'loggedMin'>> },
): AppState {
  return syncLogged(
    mapTask(state, p.taskId, (t) => ({
      ...t,
      chunks: t.chunks.map((c) => (c.id === p.chunkId ? { ...c, ...p.patch, id: c.id } : c)),
    })),
  )
}

export function deleteChunk(state: AppState, p: { taskId: string; chunkId: string }): AppState {
  return mapTask(state, p.taskId, (t) => ({ ...t, chunks: t.chunks.filter((c) => c.id !== p.chunkId) }))
}

/** New order given as chunk ids. Ids not listed keep their relative order after the listed ones. */
export function reorderChunks(state: AppState, p: { taskId: string; chunkIds: string[] }): AppState {
  return mapTask(state, p.taskId, (t) => {
    const byId = new Map(t.chunks.map((c) => [c.id, c]))
    const seen = new Set<string>()
    const out: Chunk[] = []
    for (const id of p.chunkIds) {
      const c = byId.get(id)
      if (c && !seen.has(id)) {
        out.push(c)
        seen.add(id)
      }
    }
    for (const c of t.chunks) if (!seen.has(c.id)) out.push(c)
    return { ...t, chunks: out }
  })
}

// ---------- work ----------

export function completeChunk(state: AppState, p: { chunkId: string; minutes?: number; date: ISODate }): AppState {
  const found = findChunk(state, p.chunkId)
  if (!found || found.chunk.done) return state
  const minutes = Math.max(0, Math.round(p.minutes ?? remaining(found.chunk)))
  const workLog = minutes > 0 ? [...state.workLog, { date: p.date, minutes, chunkId: p.chunkId }] : state.workLog
  const next = mapChunk({ ...state, workLog }, p.chunkId, (c) => ({ ...c, done: true, doneOn: p.date }))
  return syncLogged(next)
}

export function logChunkTime(state: AppState, p: { chunkId: string; minutes: number; date: ISODate }): AppState {
  const found = findChunk(state, p.chunkId)
  const minutes = Math.round(p.minutes)
  if (!found || minutes <= 0) return state
  return syncLogged({ ...state, workLog: [...state.workLog, { date: p.date, minutes, chunkId: p.chunkId }] })
}

/** Clears done/doneOn only. Logged time is kept. */
export function uncompleteChunk(state: AppState, p: { chunkId: string }): AppState {
  if (!findChunk(state, p.chunkId)) return state
  return mapChunk(state, p.chunkId, (c) => {
    const { doneOn: _drop, ...rest } = c
    return { ...rest, done: false }
  })
}

export function pushChunk(state: AppState, p: { chunkId: string; today: ISODate }): AppState {
  const found = findChunk(state, p.chunkId)
  if (!found || found.chunk.done) return state
  const next = mapChunk(state, p.chunkId, (c) => ({ ...c, notBefore: addDays(p.today, 1) }))
  const already = state.pushLog.some(
    (e) => e.chunkId === p.chunkId && e.date === p.today && e.reason === 'manual',
  )
  const minutes = remaining(found.chunk)
  if (already || minutes <= 0) return next
  return { ...next, pushLog: [...next.pushLog, { date: p.today, minutes, chunkId: p.chunkId, reason: 'manual' }] }
}

export function needMoreTime(state: AppState, p: { chunkId: string; minutes: number }): AppState {
  const minutes = Math.round(p.minutes)
  if (!findChunk(state, p.chunkId) || minutes <= 0) return state
  return mapChunk(state, p.chunkId, (c) => ({ ...c, estMin: c.estMin + minutes }))
}

/** "Not today -> tomorrow" for a whole task. Records what was planned for it today once per day. */
export function pushTask(state: AppState, p: { taskId: string; today: ISODate; minutes: number }): AppState {
  const task = state.tasks.find((t) => t.id === p.taskId)
  if (!task) return state
  const first = task.chunks.find((c) => !c.done)
  if (!first) return state
  const tomorrow = addDays(p.today, 1)
  const startOn = task.startOn !== undefined && task.startOn >= tomorrow ? task.startOn : tomorrow
  const next = mapTask(state, p.taskId, (t) => (t.startOn === startOn ? t : { ...t, startOn }))
  const minutes = Math.round(p.minutes)
  const ids = new Set(task.chunks.map((c) => c.id))
  const already = state.pushLog.some(
    (e) => e.reason === 'manual' && e.date === p.today && e.chunkId !== undefined && ids.has(e.chunkId),
  )
  if (already || minutes <= 0) return next
  return { ...next, pushLog: [...next.pushLog, { date: p.today, minutes, chunkId: first.id, reason: 'manual' }] }
}

/** Marks every unfinished chunk done on `date`. Logs no time. */
export function finishTask(state: AppState, p: { taskId: string; date: ISODate }): AppState {
  const task = state.tasks.find((t) => t.id === p.taskId)
  if (!task || task.chunks.every((c) => c.done)) return state
  return mapTask(state, p.taskId, (t) => ({
    ...t,
    chunks: t.chunks.map((c) => (c.done ? c : { ...c, done: true, doneOn: p.date })),
  }))
}

/** Un-finishes chunks that still have estimated time left; if none, reopens the last chunk with 15m more. */
export function reopenTask(state: AppState, p: { taskId: string }): AppState {
  const task = state.tasks.find((t) => t.id === p.taskId)
  if (!task || !task.chunks.some((c) => c.done)) return state
  const reopen = (c: Chunk): Chunk => {
    const { doneOn: _drop, ...rest } = c
    return { ...rest, done: false }
  }
  const withTime = task.chunks.some((c) => c.done && remaining(c) > 0)
  const lastId = task.chunks[task.chunks.length - 1].id
  return syncLogged(
    mapTask(state, p.taskId, (t) => ({
      ...t,
      chunks: t.chunks.map((c) => {
        if (!c.done) return c
        if (withTime) return remaining(c) > 0 ? reopen(c) : c
        return c.id === lastId ? { ...reopen(c), estMin: c.loggedMin + 15 } : c
      }),
    })),
  )
}

/** Removes one day's logged time for a chunk and/or a homework check-off. */
export function undoWork(
  state: AppState,
  p: { date: ISODate; chunkId?: string; homeworkCourseId?: string },
): AppState {
  let next = state
  if (p.chunkId !== undefined) {
    const chunkId = p.chunkId
    const found = findChunk(next, chunkId)
    if (found) {
      next = { ...next, workLog: next.workLog.filter((w) => !(w.chunkId === chunkId && w.date === p.date)) }
      if (found.chunk.done && found.chunk.doneOn === p.date) {
        next = mapChunk(next, chunkId, (c) => {
          const { doneOn: _drop, ...rest } = c
          return { ...rest, done: false }
        })
      }
      next = syncLogged(next)
    }
  }
  if (p.homeworkCourseId !== undefined) next = withoutHomework(next, p.homeworkCourseId, p.date)
  return next
}

// ---------- the day ----------

export function endDay(state: AppState, p: { date: ISODate }): AppState {
  return state.endedDay === p.date ? state : { ...state, endedDay: p.date }
}

export function resumeDay(state: AppState, _payload?: void): AppState {
  if (state.endedDay === undefined) return state
  const { endedDay: _drop, ...rest } = state
  return rest
}

// ---------- homework ----------

function withoutHomework(state: AppState, courseId: string, date: ISODate): AppState {
  return {
    ...state,
    homeworkDone: state.homeworkDone.filter((h) => !(h.courseId === courseId && h.date === date)),
    workLog: state.workLog.filter((w) => !(w.homeworkCourseId === courseId && w.date === date)),
    pushLog: state.pushLog.filter(
      (e) => !(e.homeworkCourseId === courseId && e.date === date && e.reason === 'manual'),
    ),
  }
}

export function completeHomework(state: AppState, p: { courseId: string; date: ISODate; minutes: number }): AppState {
  const minutes = Math.max(0, Math.round(p.minutes))
  const base = withoutHomework(state, p.courseId, p.date)
  return {
    ...base,
    homeworkDone: [...base.homeworkDone, { date: p.date, courseId: p.courseId, loggedMin: minutes }],
    workLog:
      minutes > 0
        ? [...base.workLog, { date: p.date, minutes, homeworkCourseId: p.courseId }]
        : base.workLog,
  }
}

export function undoHomework(state: AppState, p: { courseId: string; date: ISODate }): AppState {
  return withoutHomework(state, p.courseId, p.date)
}

export function skipHomework(state: AppState, p: { courseId: string; date: ISODate }): AppState {
  const course = state.courses.find((c) => c.id === p.courseId)
  if (!course) return state
  const base = withoutHomework(state, p.courseId, p.date)
  return {
    ...base,
    homeworkDone: [...base.homeworkDone, { date: p.date, courseId: p.courseId, loggedMin: 0 }],
    pushLog:
      course.dailyHomeworkMin > 0
        ? [
            ...base.pushLog,
            { date: p.date, minutes: course.dailyHomeworkMin, homeworkCourseId: p.courseId, reason: 'manual' },
          ]
        : base.pushLog,
  }
}

/** "Nothing assigned": checks the day off with 0 minutes and no push. Works for earlier dates too. */
export function noHomework(state: AppState, p: { courseId: string; date: ISODate }): AppState {
  if (!state.courses.some((c) => c.id === p.courseId)) return state
  const base = withoutHomework(state, p.courseId, p.date)
  return { ...base, homeworkDone: [...base.homeworkDone, { date: p.date, courseId: p.courseId, loggedMin: 0 }] }
}

// ---------- blocks ----------

/** The blocks a day currently has: its own entry, or the weekday's weekly blocks as real TimeBlocks. */
function blocksOf(state: AppState, date: ISODate): TimeBlock[] {
  const own = state.dayBlocks[date]
  if (own) return own
  return state.weeklyBlocks
    .filter((w) => w.weekday === weekdayOf(date))
    .map((w) => ({ id: `w:${w.id}:${date}`, date, start: w.start, minutes: w.minutes }))
    .sort((a, b) => clockToMin(a.start) - clockToMin(b.start))
}

const byStart = (a: { start: ClockTime }, b: { start: ClockTime }) => clockToMin(a.start) - clockToMin(b.start)

/** Clamp a block to end by 23:59. Returns undefined if it cannot be a valid block. */
function fit(start: ClockTime, minutes: number): { start: ClockTime; minutes: number } | undefined {
  if (!validClock(start) || !Number.isFinite(minutes)) return undefined
  const s = clockToMin(start)
  const m = Math.min(Math.round(minutes), DAY_END - s)
  return m > 0 ? { start, minutes: m } : undefined
}

function overlaps(others: { start: ClockTime; minutes: number }[], start: ClockTime, minutes: number): boolean {
  const s = clockToMin(start)
  const e = s + minutes
  return others.some((o) => {
    const os = clockToMin(o.start)
    return s < os + o.minutes && os < e
  })
}

function setDay(state: AppState, date: ISODate, blocks: TimeBlock[]): AppState {
  return { ...state, dayBlocks: { ...state.dayBlocks, [date]: [...blocks].sort(byStart) } }
}

export function addBlock(
  state: AppState,
  p: { date: ISODate; start: ClockTime; minutes: number; id?: string },
): AppState {
  const f = fit(p.start, p.minutes)
  if (!f) return state
  const blocks = blocksOf(state, p.date)
  if (overlaps(blocks, f.start, f.minutes)) return state
  return setDay(state, p.date, [...blocks, { id: p.id ?? newId(), date: p.date, ...f }])
}

export function updateBlock(
  state: AppState,
  p: { date: ISODate; id: string; patch: { start?: ClockTime; minutes?: number } },
): AppState {
  const blocks = blocksOf(state, p.date)
  const cur = blocks.find((b) => b.id === p.id)
  if (!cur) return state
  const f = fit(p.patch.start ?? cur.start, p.patch.minutes ?? cur.minutes)
  if (!f) return state
  const others = blocks.filter((b) => b.id !== p.id)
  if (overlaps(others, f.start, f.minutes)) return state
  return setDay(state, p.date, [...others, { ...cur, ...f }])
}

export function removeBlock(state: AppState, p: { date: ISODate; id: string }): AppState {
  const blocks = blocksOf(state, p.date)
  if (!blocks.some((b) => b.id === p.id)) return state
  return setDay(state, p.date, blocks.filter((b) => b.id !== p.id))
}

export function resetDay(state: AppState, p: { date: ISODate }): AppState {
  if (!(p.date in state.dayBlocks)) return state
  const { [p.date]: _drop, ...rest } = state.dayBlocks
  return { ...state, dayBlocks: rest }
}

export function quickAddTime(state: AppState, p: { date: ISODate; minutes: number; now: ISODateTime }): AppState {
  const add = Math.round(p.minutes)
  if (add <= 0) return state
  const blocks = blocksOf(state, p.date)
  if (blocks.length > 0) {
    const last = [...blocks].sort(byStart)[blocks.length - 1]
    const f = fit(last.start, last.minutes + add)
    if (!f || f.minutes <= last.minutes) return state
    return setDay(state, p.date, blocks.map((b) => (b.id === last.id ? { ...b, minutes: f.minutes } : b)))
  }
  let startMin = 19 * 60
  if (p.date === dateOf(p.now)) {
    const n = clockToMin(timeOf(p.now))
    startMin = Math.floor(n / 30) * 30 + 30
  }
  const f = fit(minToClock(Math.min(startMin, DAY_END)), add)
  if (!f) return state
  return setDay(state, p.date, [{ id: newId(), date: p.date, ...f }])
}

/** The "-30m" button: shrinks the day's last block, removing it when it reaches 0. */
export function removeTime(state: AppState, p: { date: ISODate; minutes: number }): AppState {
  const cut = Math.round(p.minutes)
  const blocks = blocksOf(state, p.date)
  if (cut <= 0 || blocks.length === 0) return state
  const last = [...blocks].sort(byStart)[blocks.length - 1]
  const left = last.minutes - cut
  return setDay(
    state,
    p.date,
    left > 0 ? blocks.map((b) => (b.id === last.id ? { ...b, minutes: left } : b)) : blocks.filter((b) => b.id !== last.id),
  )
}

export function addWeeklyBlock(
  state: AppState,
  p: { weekday: number; start: ClockTime; minutes: number; id?: string },
): AppState {
  const f = fit(p.start, p.minutes)
  if (!f || p.weekday < 0 || p.weekday > 6) return state
  const same = state.weeklyBlocks.filter((w) => w.weekday === p.weekday)
  if (overlaps(same, f.start, f.minutes)) return state
  const block: WeeklyBlock = { id: p.id ?? newId(), weekday: p.weekday, ...f }
  return { ...state, weeklyBlocks: [...state.weeklyBlocks, block] }
}

export function updateWeeklyBlock(
  state: AppState,
  p: { id: string; patch: { weekday?: number; start?: ClockTime; minutes?: number } },
): AppState {
  const cur = state.weeklyBlocks.find((w) => w.id === p.id)
  if (!cur) return state
  const weekday = p.patch.weekday ?? cur.weekday
  const f = fit(p.patch.start ?? cur.start, p.patch.minutes ?? cur.minutes)
  if (!f || weekday < 0 || weekday > 6) return state
  const others = state.weeklyBlocks.filter((w) => w.weekday === weekday && w.id !== p.id)
  if (overlaps(others, f.start, f.minutes)) return state
  return {
    ...state,
    weeklyBlocks: state.weeklyBlocks.map((w) => (w.id === p.id ? { ...w, weekday, ...f } : w)),
  }
}

export function removeWeeklyBlock(state: AppState, p: { id: string }): AppState {
  return { ...state, weeklyBlocks: state.weeklyBlocks.filter((w) => w.id !== p.id) }
}

// ---------- import and calendars ----------

/** Most minutes per day planned for a new task of this kind. */
export function defaultMaxPerDay(kind: TaskKind): number {
  return kind === 'project' ? 90 : 60
}

export function confirmImport(
  state: AppState,
  p: { candidates: ImportCandidate[]; courseMap: Record<string, string>; today: ISODate },
): AppState {
  let tasks = state.tasks
  const ignored = [...state.ignoredUids]
  for (const c of p.candidates) {
    if (!c.include) {
      if (!ignored.includes(c.uid)) ignored.push(c.uid)
      continue
    }
    if (c.existingTaskId) {
      tasks = tasks.map((t) =>
        t.id === c.existingTaskId ? { ...t, due: c.due, originalDue: c.originalDue, kind: c.kind } : t,
      )
      continue
    }
    const courseId = p.courseMap[c.courseName ?? ''] ?? ''
    const task: Task = {
      id: newId(),
      title: c.title,
      ...(courseId ? { courseId } : {}),
      kind: c.kind,
      due: c.due,
      originalDue: c.originalDue,
      chunks: chunksForEstimate(c.title, c.kind, c.estMin),
      source: { type: 'canvas', uid: c.uid },
      maxPerDayMin: defaultMaxPerDay(c.kind),
      createdOn: p.today,
    }
    tasks = [...tasks, task]
  }
  return syncLogged({ ...state, tasks, ignoredUids: ignored })
}

export function setBusy(state: AppState, p: { calendarId: string; events: BusyEvent[] }): AppState {
  return {
    ...state,
    busy: [
      ...state.busy.filter((e) => e.calendarId !== p.calendarId),
      ...p.events.map((e) => ({ ...e, calendarId: p.calendarId })),
    ],
  }
}

export function addFeed(state: AppState, feed: CalendarFeed): AppState {
  return { ...state, feeds: [...state.feeds, feed] }
}

export function updateFeed(state: AppState, p: { id: string; patch: Partial<Omit<CalendarFeed, 'id'>> }): AppState {
  return { ...state, feeds: state.feeds.map((f) => (f.id === p.id ? { ...f, ...p.patch, id: f.id } : f)) }
}

export function removeFeed(state: AppState, p: { id: string }): AppState {
  return {
    ...state,
    feeds: state.feeds.filter((f) => f.id !== p.id),
    busy: state.busy.filter((e) => e.calendarId !== p.id),
  }
}

// ---------- bulk dates ----------

function mapTasks(state: AppState, ids: string[], fn: (t: Task) => Task): AppState {
  const set = new Set(ids)
  return { ...state, tasks: state.tasks.map((t) => (set.has(t.id) ? fn(t) : t)) }
}

export function shiftDue(state: AppState, p: { taskIds: string[]; amount: number; unit: ShiftUnit }): AppState {
  return mapTasks(state, p.taskIds, (t) => ({ ...t, due: shiftDueDate(t.due, p.amount, p.unit) }))
}

export function applyEarlyRule(state: AppState, p: { taskIds: string[]; rule: EarlyDueRule }): AppState {
  return mapTasks(state, p.taskIds, (t) => ({ ...t, due: applyEarlyDueRule(t.due, p.rule) }))
}

export function resetDue(state: AppState, p: { taskIds: string[] }): AppState {
  return mapTasks(state, p.taskIds, (t) => ({ ...t, due: t.originalDue }))
}

// ---------- settings and misc ----------

export type SettingsPatch = Partial<Omit<Settings, 'reminders' | 'earlyDueRule'>> & {
  reminders?: Partial<Settings['reminders']>
  earlyDueRule?: Partial<Settings['earlyDueRule']>
}

export function updateSettings(state: AppState, patch: SettingsPatch): AppState {
  const { reminders, earlyDueRule, ...rest } = patch
  return {
    ...state,
    settings: {
      ...state.settings,
      ...rest,
      reminders: { ...state.settings.reminders, ...reminders },
      earlyDueRule: { ...state.settings.earlyDueRule, ...earlyDueRule },
    },
  }
}

export function replaceAll(_state: AppState, newState: AppState): AppState {
  return newState
}

export function resetAll(_state: AppState, _payload?: void): AppState {
  return initialState()
}

export const reducers = {
  addCourse,
  updateCourse,
  deleteCourse,
  addTasks,
  updateTask,
  deleteTask,
  setTaskCut,
  addChunk,
  updateChunk,
  deleteChunk,
  reorderChunks,
  completeChunk,
  logChunkTime,
  uncompleteChunk,
  pushChunk,
  pushTask,
  finishTask,
  reopenTask,
  undoWork,
  needMoreTime,
  completeHomework,
  undoHomework,
  skipHomework,
  noHomework,
  endDay,
  resumeDay,
  addBlock,
  updateBlock,
  removeBlock,
  resetDay,
  quickAddTime,
  removeTime,
  addWeeklyBlock,
  updateWeeklyBlock,
  removeWeeklyBlock,
  confirmImport,
  setBusy,
  addFeed,
  updateFeed,
  removeFeed,
  shiftDue,
  applyEarlyRule,
  resetDue,
  updateSettings,
  replaceAll,
  resetAll,
}
