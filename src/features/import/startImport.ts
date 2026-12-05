// Opening an import, from any source: save changed due dates, put what is new on the waiting list, do the saved-link
// bookkeeping, and say what is left to go through. Candidates must already be tidied (tidyCandidates). Nothing is scheduled here.
import { nowLocal, dateOf, newId } from '../../engine/time'
import { useStore } from '../../store'
import type { ImportCandidate } from '../../types'
import { useSync } from '../sync/syncStore'
import { readWaiting, useInbox } from './inbox'
import { rememberedClass } from './reviewState'
import { type InboxItem, triage } from './triage'

export interface StartResult {
  /** The source had no assignments at all. */
  empty: boolean
  /** Due dates saved because Canvas moved them. */
  updated: number
  /** New assignments put on the waiting list by this import. */
  added: number
  /** Assignments on the waiting list now (all of them, not just the new ones). */
  waiting: number
  /** New assignments that were already past. They were left out; "Go through them too" adds them. */
  past: ImportCandidate[]
  /** Nothing new, nothing moved, nothing past, and nothing already waiting. */
  nothing: boolean
}

/** A candidate as a waiting item. The class is chosen already only when a class remembers the Canvas name. */
export function toItem(c: ImportCandidate, courses: Parameters<typeof rememberedClass>[1]): InboxItem {
  const item: InboxItem = { uid: c.uid, title: c.title, due: c.due, originalDue: c.originalDue, kind: c.kind, estMin: c.estMin }
  if (c.courseName) {
    item.courseName = c.courseName
    const known = rememberedClass(c.courseName, courses)
    if (known) item.courseId = known.id
  } else {
    item.courseId = ''
  }
  return item
}

export function startImport(candidates: ImportCandidate[], opts: { url?: string; session?: boolean } = {}): StartResult {
  if (candidates.length === 0) return { empty: true, updated: 0, added: 0, waiting: readWaiting().length, past: [], nothing: false }
  const { state, act } = useStore.getState()
  const now = nowLocal()
  useInbox.getState().tidy()
  const waitingUids = new Set(readWaiting().map((i) => i.uid))
  const { fresh, changed, past } = triage(candidates, state, waitingUids)

  if (changed.length > 0) {
    // Keep each task's own kind and id: only the due dates move, and it can never add a second task.
    const keep = changed.map((c) => {
      const t = (c.existingTaskId ? state.tasks.find((x) => x.id === c.existingTaskId) : undefined) ?? state.tasks.find((x) => x.source.uid === c.uid)
      return t ? { ...c, existingTaskId: t.id, kind: t.kind } : c
    })
    act.confirmImport({ candidates: keep, courseMap: {}, today: dateOf(now) })
  }
  if (fresh.length > 0) useInbox.getState().add(fresh.map((c) => toItem(c, state.courses)))

  // An item already waiting follows Canvas: its due dates and title move, its class and place stay.
  const latest = new Map(candidates.filter((c) => waitingUids.has(c.uid)).map((c) => [c.uid, c]))
  const moved = readWaiting().filter((i) => {
    const c = latest.get(i.uid)
    return c !== undefined && (c.due !== i.due || c.originalDue !== i.originalDue || c.title !== i.title)
  })
  if (moved.length > 0) {
    const movedUids = new Set(moved.map((i) => i.uid))
    useInbox.getState().patch((i) => {
      const c = movedUids.has(i.uid) ? latest.get(i.uid) : undefined
      return c ? { ...i, title: c.title, due: c.due, originalDue: c.originalDue } : i
    })
  }

  // What used to happen when the review was confirmed. It runs on every import, also when nothing is new.
  const existing = state.feeds.find((f) => f.kind === 'canvas')
  // Rows read from the Canvas login have no saved link to update or create.
  if (existing && !opts.session) act.updateFeed({ id: existing.id, patch: { lastImported: now, ...(opts.url ? { url: opts.url } : {}) } })
  else if (!existing && opts.url) act.addFeed({ id: newId(), kind: 'canvas', label: 'Canvas', url: opts.url, lastImported: now })
  useSync.getState().setPending(null)

  const waiting = readWaiting().length
  return { empty: false, updated: changed.length, added: fresh.length, waiting, past, nothing: waiting === 0 && changed.length === 0 && past.length === 0 }
}

/** "Go through them too": put the past ones on the list. Returns the uids that really went on (they stay listed although past); the list holds 500 at most. */
export function addPast(past: ImportCandidate[]): string[] {
  const courses = useStore.getState().state.courses
  useInbox.getState().add(past.map((c) => toItem(c, courses)))
  const there = new Set(useInbox.getState().items.map((i) => i.uid))
  return past.map((c) => c.uid).filter((u) => there.has(u))
}
