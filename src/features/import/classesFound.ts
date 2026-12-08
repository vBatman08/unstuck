// "Classes found": one row per Canvas class in an import, so a class that did not come through is easy to see. Pure.
import type { IcsEvent } from '../../engine/ics'
import type { AppState, ImportCandidate } from '../../types'
import { shortClassName } from '../courses/nickname'
import { CREATE, defaultMapping } from './reviewState'
import { trailingBracketGroup } from './tidyTitle'

export interface ClassRow {
  /** The class name Canvas uses. '' on the "No class" row. */
  canvasName: string
  /** The Unstuck class it is (existing) or would be created as (short name). "No class" on the no-class row. */
  className: string
  /** Colour index of the existing class; undefined for a new class and for "No class". */
  color?: number
  /** An existing Unstuck class already has this Canvas name. */
  existing: boolean
  /** The "No class" row. */
  noClass: boolean
  /** New assignments, due from today on. */
  fresh: number
  /** Assignments already in the plan. */
  inPlan: number
  /** Assignments already on the waiting list. */
  waiting: number
  /** New assignments that are already past. */
  past: number
  /** Calendar events (not assignments) in this class; counted only when the raw events are given. */
  eventsOnly: number
}

const NO_CLASS = 'No class'

type Counts = Omit<ClassRow, 'canvasName' | 'className' | 'color' | 'existing' | 'noClass'>
const zero = (): Counts => ({ fresh: 0, inPlan: 0, waiting: 0, past: 0, eventsOnly: 0 })

/** The class name of a calendar event: the `[...]` group at the end of its summary. */
export function eventClassName(summary: string): string {
  return trailingBracketGroup(summary)?.inside ?? ''
}

/** Candidates are the tidied ones (what the import is about to use); events are the raw calendar events. */
export function classesFound(
  candidates: readonly ImportCandidate[],
  state: Pick<AppState, 'tasks' | 'ignoredUids' | 'courses'>,
  waitingUids: ReadonlySet<string>,
  events?: readonly IcsEvent[],
): ClassRow[] {
  const by = new Map<string, Counts>()
  const at = (name: string): Counts => {
    let c = by.get(name)
    if (!c) by.set(name, (c = zero()))
    return c
  }
  for (const c of candidates) {
    const row = at(c.courseName ?? '')
    const task = c.existingTaskId ? state.tasks.find((t) => t.id === c.existingTaskId) : state.tasks.find((t) => t.source.uid === c.uid)
    if (task) row.inPlan++
    else if (state.ignoredUids.includes(c.uid)) continue
    else if (waitingUids.has(c.uid)) row.waiting++
    else if (c.include) row.fresh++
    else row.past++
  }
  if (events?.some((e) => e.uid.startsWith('event-assignment') || e.uid.startsWith('event-calendar-event'))) {
    for (const e of events) if (!e.uid.startsWith('event-assignment')) at(eventClassName(e.summary)).eventsOnly++
  }

  const names = [...by.keys()].filter((n) => n !== '')
  const mapping = defaultMapping(names, state.courses)
  const rows: ClassRow[] = names.map((canvasName) => {
    const hit = mapping[canvasName] === CREATE ? undefined : state.courses.find((c) => c.id === mapping[canvasName])
    const row: ClassRow = {
      canvasName,
      className: hit ? hit.name : shortClassName(canvasName),
      existing: hit !== undefined,
      noClass: false,
      ...(by.get(canvasName) as Counts),
    }
    if (hit) row.color = hit.color
    return row
  })
  const something = (r: ClassRow) => (r.fresh > 0 ? 0 : 1)
  rows.sort((a, b) => something(a) - something(b) || a.className.localeCompare(b.className) || a.canvasName.localeCompare(b.canvasName))
  const none = by.get('')
  if (none) rows.push({ canvasName: '', className: NO_CLASS, existing: false, noClass: true, ...none })
  return rows
}
