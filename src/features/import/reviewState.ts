// Pure state logic for the Classes step of the guided import. No React, no clock, no storage.
import { addImportNames, cleanClassName, shortClassName } from '../courses/nickname'
import type { Course } from '../../types'

/** Anything with a Canvas class name: a waiting assignment. */
export interface Named {
  courseName?: string
}

// ---------- class mapping ----------

export const CREATE = '__create__'
export const NONE = ''

/** Distinct Canvas class names across the rows, sorted. */
export function classNames(rows: readonly Named[]): string[] {
  const set = new Set<string>()
  for (const r of rows) if (r.courseName) set.add(r.courseName)
  return [...set].sort((a, b) => a.localeCompare(b))
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** The class whose importNames already has this Canvas name (the person chose it before), if any. */
export function rememberedClass(name: string, courses: readonly Course[]): Course | undefined {
  const key = norm(name)
  return key === '' ? undefined : courses.find((c) => c.importNames?.some((x) => norm(x) === key))
}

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

/** Lowest colour index (0-7) not used by an existing class; falls back to rotating. */
export function nextFreeColor(used: number[]): number {
  for (let i = 0; i < 8; i++) if (!used.includes(i)) return i
  return used.length % 8
}

/**
 * Which classes to create and what to pass to confirmImport. Only classes the rows use
 * are created. New classes are named by `newNames` (empty falls back to the suggestion); Canvas
 * names given the same short name (ignoring case) share one class. `patches` lists the existing
 * classes whose importNames grow. `makeId` is injected so this stays pure.
 */
export function planCourses(
  rows: readonly Named[],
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
  for (const name of classNames(rows)) {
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
