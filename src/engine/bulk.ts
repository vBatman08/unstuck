// Bulk due-date tools and chunk splitting. Pure functions.
import type { Chunk, EarlyDueRule, ISODateTime, TaskKind } from '../types'
import { addDays, addMinutes, dateOf, newId, timeOf } from './time'

/**
 * A time of day strictly before the cutoff moves to the previous day at `rule.moveTo`.
 * Anything else is unchanged. (Whether the rule is enabled is the caller's decision.)
 */
export function applyEarlyDueRule(due: ISODateTime, rule: EarlyDueRule): ISODateTime {
  if (timeOf(due) < rule.cutoff) return `${addDays(dateOf(due), -1)}T${rule.moveTo}`
  return due
}

/** Positive amount = EARLIER, negative = later. Day shifts keep the time of day. */
export function shiftDue(due: ISODateTime, amount: number, unit: 'hours' | 'days'): ISODateTime {
  if (unit === 'days') return `${addDays(dateOf(due), -amount)}T${timeOf(due)}`
  return addMinutes(due, -Math.round(amount * 60))
}

export function defaultEstimate(kind: TaskKind): number {
  if (kind === 'project') return 180
  if (kind === 'test') return 240
  return 30
}

const MAX_PIECE = 45

/** Split an estimate into pieces of at most 45 minutes that sum exactly to estMin. */
function pieces(estMin: number): number[] {
  const n = Math.max(1, Math.ceil(estMin / MAX_PIECE))
  const base = Math.floor(estMin / n)
  const extra = estMin - base * n
  // Larger pieces first so the opening session is never the smallest.
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0))
}

export function chunksForEstimate(title: string, kind: TaskKind, estMin: number): Chunk[] {
  const est = Math.max(1, Math.round(estMin))
  const mk = (t: string, m: number): Chunk => ({ id: newId(), title: t, estMin: m, loggedMin: 0, done: false })
  if (kind === 'homework' && est <= 60) return [mk(title, est)]
  const parts = pieces(est)
  const n = parts.length
  return parts.map((m, i) => {
    if (kind === 'project') return mk(i === 0 ? 'Plan and outline' : `Work session ${i + 1} of ${n}`, m)
    if (kind === 'test') return mk(`Review ${i + 1} of ${n}`, m)
    return mk(`Part ${i + 1} of ${n}`, m)
  })
}
