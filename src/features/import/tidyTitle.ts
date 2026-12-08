// Takes the class name out of Canvas assignment titles. Pure: no React, no clock, no storage.
//   tidyTitle('Eco-City Project (Environmental Science AP-545-1(A)-S1-Flowers)', [])
//     -> { title: 'Eco-City Project', className: 'Environmental Science AP-545-1(A)-S1-Flowers' }
import type { Course, ImportCandidate, Task } from '../../types'
import { cleanClassName } from '../courses/nickname'

export interface TidyResult {
  title: string
  className?: string
}

const PAIRS: Record<string, string> = { ')': '(', ']': '[' }

const letters = (s: string) => (s.match(/[a-z]/gi) ?? []).length

/** Index of the bracket that opens the group closed by the last character, or -1 when not balanced. */
function openerOfTrailingGroup(s: string): number {
  const close = s[s.length - 1]
  const open = PAIRS[close]
  if (!open) return -1
  let depth = 0
  for (let i = s.length - 1; i >= 0; i--) {
    const ch = s[i]
    if (ch === close) depth++
    else if (ch === open) {
      depth--
      if (depth === 0) return i
      if (depth < 0) return -1
    }
  }
  return -1
}

const COUNTER = /^(?:unit|chapter|ch|week|day|part|draft|phase|station|section|lesson|module|period|set|round|form|version|quiz|test|lab|pages?|problems?)\.?\s*#?\d/i
const SCHOOL_YEAR = /(?:^|\D)20\d\d\s*[-\u2013/]\s*(?:\d{4}|\d{2})(?!\d)/
const SECTION_NUMBER = /-\s*\d{3,}/

/** Looks like a raw Canvas class name: cleaning it shortens it to a real name, and what was cut off is a teacher or code (letters), a school year or a section number. A counter ("Unit 2 - Q3") is never one. */
function looksLikeCanvasName(inside: string): boolean {
  if (COUNTER.test(inside)) return false
  const cleaned = cleanClassName(inside)
  if (cleaned.length >= inside.length || letters(cleaned) < 3) return false
  const cut = inside.slice(cleaned.length)
  return letters(cut) > 0 || SCHOOL_YEAR.test(cut) || SECTION_NUMBER.test(cut)
}

export function tidyTitle(title: string, classNames: readonly string[]): TidyResult {
  const original = title
  const known = new Set(classNames.map((n) => n.trim().toLowerCase()).filter(Boolean))
  let rest = title.trim()
  let removed: string | undefined

  const open = openerOfTrailingGroup(rest)
  if (open >= 0) {
    const inside = rest.slice(open + 1, -1).trim()
    const before = rest.slice(0, open).trim()
    if (inside && before && (known.has(inside.toLowerCase()) || looksLikeCanvasName(inside))) {
      rest = before
      removed = inside
    }
  }

  // Leading "<class>: " or "<class> - ".
  const lower = rest.toLowerCase()
  const names = [...known].sort((a, b) => b.length - a.length)
  for (const n of names) {
    for (const sep of [': ', ' - ']) {
      if (lower.startsWith(n + sep)) {
        const after = rest.slice(n.length + sep.length).trim()
        if (after) {
          if (removed === undefined) removed = rest.slice(0, n.length)
          rest = after
        }
        break
      }
    }
    if (rest !== lower && rest.length < lower.length) break
  }

  if (removed === undefined || !rest) return { title: original }
  return { title: rest, className: removed }
}

function allClassNames(courses: readonly Course[]): string[] {
  return courses.flatMap((c) => [c.name, ...(c.importNames ?? [])])
}

/**
 * A text that ends in a balanced `[...]` group (nested brackets allowed): the text before it and the group's inside, both trimmed.
 * null when it does not end in one, or when either part would be empty.
 */
export function trailingBracketGroup(text: string): { before: string; inside: string } | null {
  const s = text.trim()
  if (!s.endsWith(']')) return null
  const open = openerOfTrailingGroup(s)
  if (open < 0) return null
  const before = s.slice(0, open).trim()
  const inside = s.slice(open + 1, -1).trim()
  return before && inside ? { before, inside } : null
}

/** Tidies each candidate's title; a removed class name becomes its courseName when it had none. */
export function tidyCandidates(candidates: ImportCandidate[], courses: readonly Course[]): ImportCandidate[] {
  const all = allClassNames(courses)
  return candidates.map((c) => {
    const r = tidyTitle(c.title, c.courseName ? [c.courseName, ...all] : all)
    let out = c
    if (r.title !== c.title) {
      out = { ...c, title: r.title }
      if (!c.courseName && r.className) out.courseName = r.className
    }
    // The engine only finds a class group without brackets inside: take a nested one here.
    if (!out.courseName) {
      const g = trailingBracketGroup(out.title)
      if (g) out = { ...out, title: g.before, courseName: g.inside }
    }
    return out
  })
}

export interface TitleChange {
  id: string
  from: string
  to: string
  /** Pieces whose title equals the old task title: rename these too. */
  chunkIds: string[]
}

export function titlesToTidy(tasks: readonly Task[], courses: readonly Course[]): TitleChange[] {
  const all = allClassNames(courses)
  const out: TitleChange[] = []
  for (const t of tasks) {
    if (t.source.type !== 'canvas') continue
    const course = courses.find((c) => c.id === t.courseId)
    const names = course ? [course.name, ...(course.importNames ?? []), ...all] : all
    const r = tidyTitle(t.title, names)
    if (r.title === t.title) continue
    out.push({ id: t.id, from: t.title, to: r.title, chunkIds: t.chunks.filter((c) => c.title === t.title).map((c) => c.id) })
  }
  return out
}
