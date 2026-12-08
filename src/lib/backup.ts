// Backup export/import and the shared state validator (also used when loading localStorage).
import type { AppState, Course, ISODateTime } from '../types'
import { initialState } from '../engine/initial'
import { cleanPrepRules } from '../features/courses/prepRules'

type Rec = Record<string, unknown>
const isRec = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x)
const isStr = (x: unknown): x is string => typeof x === 'string'
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const optStr = (x: unknown) => x === undefined || isStr(x)

const DATE = /^\d{4}-\d{2}-\d{2}$/
const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
const CLOCK = /^\d{2}:\d{2}$/
const isDate = (x: unknown): x is string => isStr(x) && DATE.test(x)
const isDateTime = (x: unknown): x is string => isStr(x) && DATETIME.test(x)
const isClock = (x: unknown): x is string => isStr(x) && CLOCK.test(x)

/** Returns an error message if any item fails, naming the list and position. */
function checkList(raw: Rec, key: string, label: string, what: string, ok: (x: Rec) => boolean): string | undefined {
  const list = raw[key]
  if (!Array.isArray(list)) return `The ${label} in this backup are missing or damaged.`
  for (let i = 0; i < list.length; i++) {
    const item = list[i]
    if (!isRec(item) || !ok(item)) return `${what} number ${i + 1} is damaged or incomplete.`
  }
  return undefined
}

function checkChunk(c: unknown): boolean {
  return (
    isRec(c) &&
    isStr(c.id) &&
    isStr(c.title) &&
    isNum(c.estMin) &&
    isNum(c.loggedMin) &&
    typeof c.done === 'boolean' &&
    (c.doneOn === undefined || isDate(c.doneOn)) &&
    (c.notBefore === undefined || isDate(c.notBefore))
  )
}

/** Cleans a class: importNames kept only as a list of strings (trimmed, de-duplicated, at most 20); prepRules through cleanPrepRules. */
function cleanImportNames(c0: Course): Course {
  const { prepRules, ...c } = c0
  const rules = cleanPrepRules(prepRules)
  const { importNames, ...base } = c
  const rest: Course = rules ? { ...base, prepRules: rules } : base
  if (!Array.isArray(importNames)) return rest
  const names = [...new Set((importNames as unknown[]).filter(isStr).map((n) => n.trim()).filter(Boolean))].slice(0, 20)
  return names.length > 0 ? { ...rest, importNames: names } : rest
}

/** Keeps the Revision 8 settings only when well-formed; anything else is dropped. */
function cleanNewSettings(s: Rec, rem: Rec): Pick<AppState['settings'], 'freePeriod' | 'focusRhythm' | 'recapTime'> & { recap?: boolean } {
  const out: Pick<AppState['settings'], 'freePeriod' | 'focusRhythm' | 'recapTime'> & { recap?: boolean } = {}
  if (isRec(s.freePeriod)) {
    const f = s.freePeriod
    const fp: NonNullable<AppState['settings']['freePeriod']> = {}
    if (typeof f.off === 'boolean') fp.off = f.off
    if (isClock(f.time)) fp.time = f.time
    if (isDate(f.answered)) fp.answered = f.answered
    if (Object.keys(fp).length > 0) out.freePeriod = fp
  }
  if (s.focusRhythm === '25-5' || s.focusRhythm === '45-10' || s.focusRhythm === 'none') out.focusRhythm = s.focusRhythm
  if (isClock(s.recapTime)) out.recapTime = s.recapTime
  if (typeof rem.recap === 'boolean') out.recap = rem.recap
  return out
}

/** Validate an unknown value as an AppState, filling in missing settings with defaults. */
export function normalizeState(raw: unknown): { ok: true; state: AppState } | { ok: false; error: string } {
  if (!isRec(raw)) return { ok: false, error: 'The saved data is not in the expected format.' }
  if (raw.schemaVersion !== 1) {
    return { ok: false, error: 'This data was saved by a different version of the app, so it cannot be read.' }
  }
  const problems = [
    checkList(raw, 'courses', 'courses', 'Course', (c) =>
      isStr(c.id) && isStr(c.name) && isNum(c.color) && isNum(c.dailyHomeworkMin) &&
      Array.isArray(c.homeworkDays) && c.homeworkDays.every(isNum)),
    checkList(raw, 'tasks', 'tasks', 'Task', (t) =>
      isStr(t.id) && isStr(t.title) && optStr(t.courseId) &&
      (t.kind === 'homework' || t.kind === 'project' || t.kind === 'test') &&
      isDateTime(t.due) && isDateTime(t.originalDue) && isDate(t.createdOn) &&
      Array.isArray(t.chunks) && t.chunks.every(checkChunk) &&
      isRec(t.source) && (t.source.type === 'manual' || t.source.type === 'template' || t.source.type === 'canvas')),
    checkList(raw, 'weeklyBlocks', 'weekly study times', 'Weekly block', (b) =>
      isStr(b.id) && isNum(b.weekday) && isClock(b.start) && isNum(b.minutes)),
    checkList(raw, 'busy', 'calendar events', 'Busy event', (e) =>
      isStr(e.id) && isDateTime(e.start) && isDateTime(e.end) && isStr(e.calendarId)),
    checkList(raw, 'feeds', 'calendar links', 'Calendar feed', (f) =>
      isStr(f.id) && (f.kind === 'canvas' || f.kind === 'busy') && isStr(f.label) && optStr(f.url)),
    checkList(raw, 'workLog', 'logged work', 'Work log entry', (w) =>
      isDate(w.date) && isNum(w.minutes) && optStr(w.chunkId) && optStr(w.homeworkCourseId)),
    checkList(raw, 'homeworkDone', 'homework check-offs', 'Homework check-off', (h) =>
      isDate(h.date) && isStr(h.courseId) && isNum(h.loggedMin)),
    checkList(raw, 'pushLog', 'pushed work', 'Push log entry', (e) =>
      isDate(e.date) && isNum(e.minutes) && (e.reason === 'manual' || e.reason === 'rollover')),
  ].find((x) => x !== undefined)
  if (problems) return { ok: false, error: problems }

  if (!Array.isArray(raw.ignoredUids) || !raw.ignoredUids.every(isStr)) {
    return { ok: false, error: 'The skipped imports in this backup are missing or damaged.' }
  }
  if (!isRec(raw.dayBlocks)) return { ok: false, error: 'The study times for specific days in this backup are missing or damaged.' }
  for (const [date, list] of Object.entries(raw.dayBlocks)) {
    if (!DATE.test(date) || !Array.isArray(list)) return { ok: false, error: `The blocks for "${date}" are damaged.` }
    for (const b of list) {
      if (!isRec(b) || !isStr(b.id) || !isDate(b.date) || !isClock(b.start) || !isNum(b.minutes)) {
        return { ok: false, error: `A time block on ${date} is damaged or incomplete.` }
      }
    }
  }
  if (raw.lastRolloverDate !== undefined && !isDate(raw.lastRolloverDate)) {
    return { ok: false, error: 'The last-rollover date is not a valid date.' }
  }
  if (raw.settings !== undefined && !isRec(raw.settings)) {
    return { ok: false, error: 'The settings section is damaged.' }
  }

  const base = initialState()
  const s = (raw.settings ?? {}) as Rec
  const rawRem = isRec(s.reminders) ? s.reminders : {}
  const { recap, ...newSettings } = cleanNewSettings(s, rawRem)
  const { freePeriod: _fp, focusRhythm: _fr, recapTime: _rt, ...sRest } = s
  const { recap: _rr, ...remRest } = rawRem
  const settings = {
    ...base.settings,
    ...sRest,
    ...newSettings,
    reminders: { ...base.settings.reminders, ...remRest, ...(recap !== undefined ? { recap } : {}) },
    earlyDueRule: { ...base.settings.earlyDueRule, ...(isRec(s.earlyDueRule) ? s.earlyDueRule : {}) },
  } as AppState['settings']
  const loaded = raw as unknown as AppState
  const sums = new Map<string, number>()
  for (const w of loaded.workLog) if (w.chunkId) sums.set(w.chunkId, (sums.get(w.chunkId) ?? 0) + w.minutes)
  const courses = loaded.courses.map(cleanImportNames)
  const tasks = loaded.tasks.map((t) => {
    const { noPrep, ...rest } = t
    return {
      ...rest,
      ...(noPrep === true && t.cut === true ? { noPrep: true } : {}),
      chunks: t.chunks.map((c) => ({ ...c, loggedMin: sums.get(c.id) ?? 0 })),
    }
  })
  return { ok: true, state: { ...loaded, courses, tasks, settings } }
}

export function exportBackup(state: AppState, exportedAt: ISODateTime): string {
  return JSON.stringify({ app: 'unstuck', version: 1, exportedAt, state }, null, 2)
}

export function parseBackup(text: string): { ok: true; state: AppState } | { ok: false; error: string } {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, error: 'This file is not valid JSON. Pick a backup file saved from this app.' }
  }
  if (!isRec(data) || data.app !== 'unstuck') {
    return { ok: false, error: 'This file is not an Unstuck backup.' }
  }
  if (data.version !== 1) {
    return { ok: false, error: 'This backup was made by a different version of the app and cannot be read.' }
  }
  if (!isRec(data.state)) return { ok: false, error: 'This backup has no saved data in it.' }
  return normalizeState(data.state)
}

export function downloadBackup(state: AppState, now: ISODateTime): void {
  const blob = new Blob([exportBackup(state, now)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `unstuck-backup-${now.slice(0, 10)}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
