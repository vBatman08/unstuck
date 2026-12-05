// Per-class "assignments like this take this long" rules. Pure.
import type { AppState, AssignmentType, Chunk, Course, ISODateTime, PrepRule, Task, TaskKind } from '../../types'
import { ASSIGNMENT_TYPES, TYPE_LABELS, assignmentType } from './assignmentType'

export const MAX_RULES = 20
export const MAX_WORD = 30

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function wordMatches(word: string, title: string): boolean {
  const w = word.trim()
  if (!w) return false
  const body = w.split(/\s+/).map(escape).join('\\s+')
  return new RegExp(`(?<![\\p{L}\\p{N}])${body}(?![\\p{L}\\p{N}])`, 'iu').test(title)
}

export function matchesRule(rule: PrepRule, title: string): boolean {
  if (rule.word !== undefined) return wordMatches(rule.word, title)
  if (rule.type !== undefined) return assignmentType(title) === rule.type
  return false
}

/** Word rules first, then the type rule; list order within each. */
export function ruleFor(course: Pick<Course, 'prepRules'> | undefined, title: string): PrepRule | undefined {
  const rules = course?.prepRules ?? []
  return rules.find((r) => r.word !== undefined && matchesRule(r, title)) ?? rules.find((r) => r.word === undefined && matchesRule(r, title))
}

const sameTarget = (a: PrepRule, b: PrepRule) =>
  (a.type !== undefined && a.type === b.type) ||
  (a.word !== undefined && b.word !== undefined && a.word.trim().toLowerCase() === b.word.trim().toLowerCase())

/** A second rule for the same type or word replaces the first (in its place). At most 20: the oldest drop off. */
export function upsertRule(rules: readonly PrepRule[] | undefined, rule: PrepRule): PrepRule[] {
  const list = [...(rules ?? [])]
  const i = list.findIndex((r) => sameTarget(r, rule))
  if (i >= 0) list[i] = rule
  else list.push(rule)
  return list.slice(-MAX_RULES)
}

export function ruleLabel(rule: PrepRule): string {
  if (rule.word !== undefined) return `Title has "${rule.word}"`
  return rule.type ? TYPE_LABELS[rule.type].plural : ''
}

/** Adds a rule; an earlier rule for the same type or word is dropped (the last one wins). */
function pushLast(out: PrepRule[], rule: PrepRule) {
  for (let i = out.length - 1; i >= 0; i--) if (sameTarget(out[i], rule)) out.splice(i, 1)
  out.push(rule)
}

/** For backups: keeps only valid rules. Undefined when none are left. */
export function cleanPrepRules(raw: unknown): PrepRule[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: PrepRule[] = []
  for (const r of raw as unknown[]) {
    if (out.length >= MAX_RULES) break
    if (typeof r !== 'object' || r === null || Array.isArray(r)) continue
    const x = r as Record<string, unknown>
    if (typeof x.id !== 'string' || !x.id) continue
    if (typeof x.minutes !== 'number' || !Number.isInteger(x.minutes) || x.minutes < 0 || x.minutes > 600) continue
    const hasType = x.type !== undefined
    const hasWord = x.word !== undefined
    if (hasType === hasWord) continue
    if (hasType) {
      if (typeof x.type !== 'string' || !(ASSIGNMENT_TYPES as readonly string[]).includes(x.type)) continue
      pushLast(out, { id: x.id, type: x.type as AssignmentType, minutes: x.minutes })
    } else {
      if (typeof x.word !== 'string') continue
      const word = x.word.trim()
      if (word.length < 1 || word.length > MAX_WORD) continue
      pushLast(out, { id: x.id, word, minutes: x.minutes })
    }
  }
  return out.length > 0 ? out : undefined
}

export interface RuleChange {
  before: Task
  after: Task
}

const isFinished = (t: Task) => t.chunks.length > 0 && t.chunks.every((c) => c.done)
const isStarted = (t: Task, pushed: ReadonlySet<string>) => t.chunks.some((c) => c.done || c.loggedMin > 0 || pushed.has(c.id))

/**
 * Which tasks of this class a new rule would change, and how many started ones it leaves alone.
 * Only Canvas tasks, only ones this rule is the winning rule for, only ones not yet due.
 * `pushedChunkIds`: ids of pieces that appear in the push log (they count as started).
 */
export function planRuleApply(
  tasks: readonly Task[],
  course: Pick<Course, 'id' | 'prepRules'>,
  rule: PrepRule,
  makeChunks: (title: string, kind: TaskKind, estMin: number) => Chunk[],
  now: ISODateTime,
  pushedChunkIds: ReadonlySet<string> = new Set(),
): { changes: RuleChange[]; leftStarted: number } {
  const changes: RuleChange[] = []
  let leftStarted = 0
  for (const t of tasks) {
    if (t.courseId !== course.id || t.source.type !== 'canvas') continue
    if (ruleFor(course, t.title)?.id !== rule.id) continue
    if (t.due <= now) continue
    if (isFinished(t)) continue
    if (t.cut && !t.noPrep) continue
    if (rule.minutes === 0) {
      if (t.noPrep) continue
      changes.push({ before: t, after: { ...t, cut: true, noPrep: true } })
      continue
    }
    const total = t.chunks.reduce((s, c) => s + c.estMin, 0)
    if (!t.noPrep && total === rule.minutes) continue
    if (isStarted(t, pushedChunkIds)) {
      leftStarted++
      continue
    }
    const { cut: _cut, noPrep: _noPrep, ...rest } = t
    changes.push({ before: t, after: { ...rest, chunks: makeChunks(t.title, t.kind, rule.minutes) } })
  }
  return { changes, leftStarted }
}

/** Writes each change into its task, in place. Nothing else about the task or the list changes. */
export function applyRuleChanges(state: AppState, changes: readonly RuleChange[]): AppState {
  const by = new Map(changes.map((c) => [c.after.id, c.after]))
  return {
    ...state,
    tasks: state.tasks.map((t) => {
      const a = by.get(t.id)
      if (!a) return t
      const { cut: _c, noPrep: _n, ...rest } = t
      return { ...rest, ...(a.cut ? { cut: true } : {}), ...(a.noPrep ? { noPrep: true } : {}), chunks: a.chunks }
    }),
  }
}

const samePieces = (a: readonly Chunk[], b: readonly Chunk[]) =>
  a.length === b.length && a.every((c, i) => c.id === b[i].id && c.done === b[i].done && c.loggedMin === b[i].loggedMin)

/** Undo: only tasks still exactly as Apply left them go back; only cut, noPrep and the pieces are restored. */
export function undoRuleChanges(state: AppState, changes: readonly RuleChange[]): AppState {
  const by = new Map(changes.map((c) => [c.after.id, c]))
  return {
    ...state,
    tasks: state.tasks.map((t) => {
      const c = by.get(t.id)
      if (!c) return t
      if (!samePieces(t.chunks, c.after.chunks) || !!t.cut !== !!c.after.cut || !!t.noPrep !== !!c.after.noPrep) return t
      const { cut: _c, noPrep: _n, ...rest } = t
      return { ...rest, ...(c.before.cut ? { cut: true } : {}), ...(c.before.noPrep ? { noPrep: true } : {}), chunks: c.before.chunks }
    }),
  }
}
