// Sorts Canvas candidates into what to ask about, what to just update, and what is in the past. Pure.
import type { AppState, Chunk, ISODate, ImportCandidate, ISODateTime, Task, TaskKind } from '../../types'

export interface Triage {
  /** Not a task, not ignored, not past, not already waiting. */
  fresh: ImportCandidate[]
  /** Already a task and Canvas's original due date differs. */
  changed: ImportCandidate[]
  /** New but already past. */
  past: ImportCandidate[]
}

export function triage(
  candidates: readonly ImportCandidate[],
  state: Pick<AppState, 'tasks' | 'ignoredUids'>,
  waitingUids: ReadonlySet<string>,
): Triage {
  const out: Triage = { fresh: [], changed: [], past: [] }
  for (const c of candidates) {
    const task = c.existingTaskId ? state.tasks.find((t) => t.id === c.existingTaskId) : state.tasks.find((t) => t.source.uid === c.uid)
    if (task) {
      if (c.include && task.originalDue !== c.originalDue) out.changed.push(c)
      continue
    }
    if (state.ignoredUids.includes(c.uid) || waitingUids.has(c.uid)) continue
    if (c.include) out.fresh.push(c)
    else out.past.push(c)
  }
  return out
}

/** One assignment on the waiting list. courseId: undefined = class not chosen yet, '' = no class. */
export interface InboxItem {
  uid: string
  title: string
  courseName?: string
  due: ISODateTime
  originalDue: ISODateTime
  kind: TaskKind
  estMin: number
  courseId?: string
}

export type Decision =
  | { action: 'add'; minutes: number }
  | { action: 'noPrep' }
  | { action: 'done' }
  | { action: 'skip' }

export function taskFromItem(
  item: InboxItem,
  decision: Decision,
  opts: {
    today: ISODate
    makeId: () => string
    makeChunks: (title: string, kind: TaskKind, estMin: number) => Chunk[]
    maxPerDay: (kind: TaskKind) => number
  },
): Task {
  const minutes = decision.action === 'add' ? decision.minutes : item.estMin
  let chunks = opts.makeChunks(item.title, item.kind, minutes)
  if (decision.action === 'done') chunks = chunks.map((c) => ({ ...c, done: true, loggedMin: 0 }))
  const task: Task = {
    id: opts.makeId(),
    title: item.title,
    ...(item.courseId ? { courseId: item.courseId } : {}),
    kind: item.kind,
    due: item.due,
    originalDue: item.originalDue,
    chunks,
    source: { type: 'canvas', uid: item.uid },
    maxPerDayMin: opts.maxPerDay(item.kind),
    createdOn: opts.today,
  }
  if (decision.action === 'skip') task.cut = true
  if (decision.action === 'noPrep') {
    task.cut = true
    task.noPrep = true
  }
  return task
}
