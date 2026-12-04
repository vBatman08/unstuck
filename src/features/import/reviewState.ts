// Pure state logic for the Canvas import review step. No React, no clock, no storage.
import { applyEarlyDueRule, defaultEstimate, shiftDue } from '../../engine/bulk'
import { fmtMin } from '../../engine/time'
import { addImportNames, cleanClassName, shortClassName } from '../courses/nickname'
import type { Course, EarlyDueRule, ImportCandidate, TaskKind } from '../../types'

/** An ImportCandidate plus the bits of review-only state. */
export interface ReviewRow extends ImportCandidate {
  /** The user typed an estimate for this row, so changing the kind must not reset it. */
  estEdited: boolean
  /** The due date was moved by hand ("Move earlier by"), so the early-due rule leaves it alone. */
  dueShifted: boolean
  /** The row started out excluded (past due or deleted before): it is listed under "Left out". */
  startedOut: boolean
}

export function toRows(candidates: ImportCandidate[]): ReviewRow[] {
  return candidates.map((c) => ({ ...c, estEdited: false, dueShifted: false, startedOut: !c.include }))
}

/** Strip the review-only fields before handing rows to act.confirmImport. */
export function toCandidates(rows: ReviewRow[]): ImportCandidate[] {
  return rows.map((r) => {
    const { estEdited: _e, dueShifted: _d, startedOut: _s, ...cand } = r
    void _e
    void _d
    void _s
    return cand
  })
}

const edit = (rows: ReviewRow[], ids: ReadonlySet<string>, fn: (r: ReviewRow) => ReviewRow): ReviewRow[] =>
  rows.map((r) => (ids.has(r.uid) ? fn(r) : r))
const one = (uid: string): ReadonlySet<string> => new Set([uid])

/** Recompute every row's due from its original due. Hand-shifted rows keep their date. */
export function applyRule(rows: ReviewRow[], rule: EarlyDueRule): ReviewRow[] {
  return rows.map((r) => {
    if (r.dueShifted) return r
    const due = rule.enabled ? applyEarlyDueRule(r.originalDue, rule) : r.originalDue
    return due === r.due ? r : { ...r, due }
  })
}

function withKind(r: ReviewRow, kind: TaskKind): ReviewRow {
  return { ...r, kind, estMin: r.estEdited ? r.estMin : defaultEstimate(kind) }
}
function withEstimate(r: ReviewRow, estMin: number): ReviewRow {
  return { ...r, estMin, estEdited: true }
}

export const setTitle = (rows: ReviewRow[], uid: string, title: string): ReviewRow[] =>
  edit(rows, one(uid), (r) => ({ ...r, title }))
export const setInclude = (rows: ReviewRow[], uid: string, include: boolean): ReviewRow[] =>
  edit(rows, one(uid), (r) => ({ ...r, include }))
export const setKind = (rows: ReviewRow[], uid: string, kind: TaskKind): ReviewRow[] =>
  edit(rows, one(uid), (r) => withKind(r, kind))
export const setEstimate = (rows: ReviewRow[], uid: string, estMin: number): ReviewRow[] =>
  edit(rows, one(uid), (r) => withEstimate(r, estMin))

export const bulkSetKind = (rows: ReviewRow[], ids: ReadonlySet<string>, kind: TaskKind): ReviewRow[] =>
  edit(rows, ids, (r) => withKind(r, kind))
export const bulkSetEstimate = (rows: ReviewRow[], ids: ReadonlySet<string>, estMin: number): ReviewRow[] =>
  edit(rows, ids, (r) => withEstimate(r, estMin))
export const bulkLeaveOut = (rows: ReviewRow[], ids: ReadonlySet<string>): ReviewRow[] =>
  edit(rows, ids, (r) => ({ ...r, include: false }))
/** Move due dates earlier by `amount` hours or days (negative = later). */
export const bulkShift = (rows: ReviewRow[], ids: ReadonlySet<string>, amount: number, unit: 'hours' | 'days'): ReviewRow[] =>
  edit(rows, ids, (r) => ({ ...r, due: shiftDue(r.due, amount, unit), dueShifted: true }))

export interface ReviewSummary {
  /** Included rows. */
  count: number
  /** Included rows that will be added as new tasks. */
  newCount: number
  /** Included rows that already exist and only get a new due date. */
  updateCount: number
  /** Minutes of estimated work across included new rows (updates keep their own chunks). */
  totalMin: number
  leftOutCount: number
}

export function summarize(rows: ReviewRow[]): ReviewSummary {
  let newCount = 0
  let updateCount = 0
  let totalMin = 0
  let leftOutCount = 0
  for (const r of rows) {
    if (!r.include) {
      leftOutCount += 1
    } else if (r.existingTaskId) {
      updateCount += 1
    } else {
      newCount += 1
      totalMin += r.estMin
    }
  }
  return { count: newCount + updateCount, newCount, updateCount, totalMin, leftOutCount }
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "14 assignments, 9h 30m" */
export function summaryLine(s: ReviewSummary): string {
  const head = plural(s.count, 'assignment', 'assignments')
  return s.newCount > 0 ? `${head}, ${fmtMin(s.totalMin)}` : head
}

/** Says exactly what Confirm will do. */
export function confirmLabel(s: ReviewSummary): string {
  if (s.count === 0) return 'Nothing selected to add'
  if (s.updateCount === 0) return `Add ${plural(s.newCount, 'assignment', 'assignments')}`
  if (s.newCount === 0) return `Update ${plural(s.updateCount, 'due date', 'due dates')}`
  return `Add ${plural(s.newCount, 'assignment', 'assignments')} and update ${plural(s.updateCount, 'due date', 'due dates')}`
}

// ---------- class mapping ----------

export const CREATE = '__create__'
export const NONE = ''

/** Distinct Canvas class names across the rows, sorted. */
export function classNames(rows: ReviewRow[], includedOnly = false): string[] {
  const set = new Set<string>()
  for (const r of rows) if (r.courseName && (!includedOnly || r.include)) set.add(r.courseName)
  return [...set].sort((a, b) => a.localeCompare(b))
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Starting choice per class name: a class that already remembers it, a class with the same or short name, a loose match, else "create". */
export function defaultMapping(names: string[], courses: Course[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const n of names) {
    const key = norm(n)
    const same = new Set([key, norm(cleanClassName(n)), norm(shortClassName(n))])
    same.delete('')
    const cw = norm(cleanClassName(n)).split(' ')
    const loose = (c: Course) => {
      const cn = norm(c.name)
      if (cn.length < 4) return false
      const nw = cn.split(' ')
      const [short, long] = nw.length <= cw.length ? [nw, cw] : [cw, nw]
      return short.every((w) => long.includes(w))
    }
    const hit =
      courses.find((c) => c.importNames?.some((x) => norm(x) === key)) ??
      courses.find((c) => same.has(norm(c.name))) ??
      courses.find((c) => key !== '' && loose(c))
    out[n] = hit ? hit.id : CREATE
  }
  return out
}

/** The suggested short name for each Canvas class name. */
export function suggestedNames(names: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  for (const n of names) out[n] = shortClassName(n)
  return out
}

/** What to call a Canvas class on screen: the chosen class, the new short name, or the suggestion. */
export function classLabel(name: string, choice: string | undefined, courses: Course[], newNames: Record<string, string>): string {
  if (choice === CREATE) return newNames[name]?.trim() || shortClassName(name)
  const hit = choice ? courses.find((c) => c.id === choice) : undefined
  return hit ? hit.name : shortClassName(name)
}

/** Lowest colour index (0-7) not used by an existing class; falls back to rotating. */
export function nextFreeColor(used: number[]): number {
  for (let i = 0; i < 8; i++) if (!used.includes(i)) return i
  return used.length % 8
}

/**
 * Which classes to create and what to pass to confirmImport. Only classes that included rows use
 * are created. New classes are named by `newNames` (empty falls back to the suggestion); Canvas
 * names given the same short name (ignoring case) share one class. `patches` lists the existing
 * classes whose importNames grow. `makeId` is injected so this stays pure.
 */
export function planCourses(
  rows: ReviewRow[],
  choices: Record<string, string>,
  courses: Course[],
  makeId: () => string,
  newNames: Record<string, string> = {},
): { toCreate: Course[]; courseMap: Record<string, string>; patches: { id: string; importNames: string[] }[] } {
  const toCreate: Course[] = []
  const courseMap: Record<string, string> = {}
  const byShort = new Map<string, Course>()
  const added = new Map<string, string[]>()
  const used = courses.map((c) => c.color)
  for (const name of classNames(rows, true)) {
    const choice = choices[name] ?? NONE
    if (choice === NONE) continue
    if (choice === CREATE) {
      const short = newNames[name]?.trim() || shortClassName(name)
      const same = byShort.get(short.toLowerCase())
      if (same) {
        same.importNames = addImportNames(same.importNames, [name])
        courseMap[name] = same.id
        continue
      }
      const existing = courses.find((c) => c.name.trim().toLowerCase() === short.toLowerCase())
      if (existing) {
        courseMap[name] = existing.id
        added.set(existing.id, [...(added.get(existing.id) ?? []), name])
        continue
      }
      const color = nextFreeColor(used)
      used.push(color)
      const course: Course = { id: makeId(), name: short, color, dailyHomeworkMin: 0, homeworkDays: [], importNames: addImportNames([], [name]) }
      toCreate.push(course)
      byShort.set(short.toLowerCase(), course)
      courseMap[name] = course.id
    } else if (courses.some((c) => c.id === choice)) {
      courseMap[name] = choice
      added.set(choice, [...(added.get(choice) ?? []), name])
    }
  }
  const patches: { id: string; importNames: string[] }[] = []
  for (const [id, names] of added) {
    const c = courses.find((x) => x.id === id)
    const next = addImportNames(c?.importNames, names)
    if (next.length !== (c?.importNames?.length ?? 0) || next.some((n, i) => n !== c?.importNames?.[i])) patches.push({ id, importNames: next })
  }
  return { toCreate, courseMap, patches }
}
