// The "Rules for this class" add row: options, validation, one-line labels. Pure.
import type { AssignmentType, PrepRule } from '../../types'
import { fmtMin } from '../../engine/time'
import { ASSIGNMENT_TYPES, TYPE_LABELS } from './assignmentType'
import { MAX_RULES, MAX_WORD, ruleLabel, upsertRule } from './prepRules'

export const WORD_VALUE = 'word'

export const KIND_OPTIONS: { value: string; label: string }[] = [
  ...ASSIGNMENT_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t].plural })),
  { value: WORD_VALUE, label: 'Title has a word…' },
]

export const RULE_MINUTES = [0, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240]

export const minutesLabel = (m: number): string => (m === 0 ? 'No prep' : fmtMin(m))

export const MINUTE_OPTIONS = RULE_MINUTES.map((m) => ({ value: String(m), label: minutesLabel(m) }))

/** "Quizzes · No prep", `Title has "vocab" · 15m`. */
export const ruleLine = (r: PrepRule): string => `${ruleLabel(r)} · ${minutesLabel(r.minutes)}`

const sameTarget = (a: PrepRule, b: PrepRule) =>
  (a.type !== undefined && a.type === b.type) ||
  (a.word !== undefined && b.word !== undefined && a.word.trim().toLowerCase() === b.word.trim().toLowerCase())

export type BuiltRule = { rule: PrepRule; error?: undefined } | { rule?: undefined; error: string }

/** Checks the add row. `kind` is an assignment type or WORD_VALUE. */
export function buildRule(kind: string, wordText: string, minutes: number, existing: readonly PrepRule[], id: string): BuiltRule {
  let rule: PrepRule
  if (kind === WORD_VALUE) {
    const word = wordText.trim().replace(/\s+/g, ' ')
    if (!word) return { error: 'Type a word or short phrase.' }
    if (word.length > MAX_WORD) return { error: `Use ${MAX_WORD} characters or fewer.` }
    rule = { id, word, minutes }
  } else if ((ASSIGNMENT_TYPES as readonly string[]).includes(kind)) {
    rule = { id, type: kind as AssignmentType, minutes }
  } else {
    return { error: 'Pick what the rule is for.' }
  }
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 600) return { error: 'Pick a time.' }
  if (existing.length >= MAX_RULES && !existing.some((r) => sameTarget(r, rule))) {
    return { error: `A class can have ${MAX_RULES} rules. Remove one first.` }
  }
  return { rule }
}

/** Adds or replaces (same type or word), and returns the list with the rule as stored. */
export function saveRule(existing: readonly PrepRule[], rule: PrepRule): { rules: PrepRule[]; saved: PrepRule } {
  const rules = upsertRule(existing, rule)
  return { rules, saved: rules.find((r) => r.id === rule.id) ?? rules.find((r) => sameTarget(r, rule)) ?? rule }
}

export const assignmentsWord = (n: number): string => `${n} ${n === 1 ? 'assignment' : 'assignments'}`
