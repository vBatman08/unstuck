// Pure: which feed candidates are worth showing the person. No React, no clock, no storage.
import type { AppState, ImportCandidate } from '../../types'

export interface FeedDiff {
  /** New assignments, plus already-imported ones whose original due date changed, in the order given. */
  candidates: ImportCandidate[]
  newCount: number
  changedCount: number
}

/**
 * New = not imported yet, not ignored, not already past. Changed = imported before and Canvas's
 * original due date is not the one saved with the task. Anything the person ignored is never offered, and neither is one already on the waiting list.
 */
export function diffFeed(candidates: ImportCandidate[], state: Pick<AppState, 'tasks' | 'ignoredUids'>, waitingUids?: ReadonlySet<string>): FeedDiff {
  const out: ImportCandidate[] = []
  let newCount = 0
  let changedCount = 0
  for (const c of candidates) {
    if (state.ignoredUids.includes(c.uid) || !c.include) continue
    const task = c.existingTaskId ? state.tasks.find((t) => t.id === c.existingTaskId) : state.tasks.find((t) => t.source.uid === c.uid)
    if (!task) {
      if (waitingUids?.has(c.uid)) continue
      newCount++
      out.push(c)
    } else if (task.originalDue !== c.originalDue) {
      changedCount++
      out.push(c)
    }
  }
  return { candidates: out, newCount, changedCount }
}

/** Same set of things to review, whatever the order: used so a dismissed banner stays dismissed. */
export function diffSignature(candidates: ImportCandidate[]): string {
  return candidates
    .map((c) => `${c.uid}@${c.originalDue}`)
    .sort()
    .join('|')
}

/** "Canvas has 2 new assignments and 1 changed date." A zero part is left out. Empty when both are zero. */
export function bannerText(newCount: number, changedCount: number): string {
  const parts: string[] = []
  if (newCount > 0) parts.push(`${newCount} new ${newCount === 1 ? 'assignment' : 'assignments'}`)
  if (changedCount > 0) parts.push(`${changedCount} changed ${changedCount === 1 ? 'date' : 'dates'}`)
  return parts.length === 0 ? '' : `Canvas has ${parts.join(' and ')}.`
}
