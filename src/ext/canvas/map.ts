// Canvas planner items (unknown JSON) -> the engine's IcsEvent, so canvasCandidates can run unchanged.
// Keeps graded things with a due date that are not submitted, excused or marked complete. Pure.
import type { IcsEvent } from '../../engine/ics'
import { fromDate } from '../../engine/time'

const GRADED_TYPES = new Set(['assignment', 'quiz', 'discussion_topic'])

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** A Canvas id: a positive whole number, as a number or a digit string. */
function idOf(v: unknown): string | null {
  if (typeof v === 'number' && Number.isInteger(v) && v > 0) return String(v)
  if (typeof v === 'string' && /^[1-9]\d{0,17}$/.test(v.trim())) return v.trim()
  return null
}

/** Text with the brackets the engine's "Title [Course]" splitter looks for taken out. */
function cleanPart(v: unknown): string {
  return typeof v === 'string' ? v.replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim() : ''
}

/** The Canvas assignment id behind an item, or null when it is not a graded thing. */
function assignmentId(type: string, item: Obj, plannable: Obj): string | null {
  if (type === 'assignment') return idOf(item.plannable_id) ?? idOf(plannable.id)
  return idOf(plannable.assignment_id)
}

function isDone(item: Obj): boolean {
  const s = item.submissions
  if (isObj(s) && (s.submitted === true || s.excused === true)) return true
  const o = item.planner_override
  return isObj(o) && o.marked_complete === true
}

function linkOf(item: Obj, plannable: Obj, origin: string): string | undefined {
  for (const raw of [item.html_url, plannable.url]) {
    if (typeof raw !== 'string' || raw.trim() === '') continue
    try {
      const u = new URL(raw.trim(), origin)
      if (u.protocol === 'https:' || u.protocol === 'http:') return u.href
    } catch {
      // not a link: try the next one
    }
  }
  return undefined
}

function toEvent(item: unknown, origin: string): IcsEvent | null {
  if (!isObj(item) || typeof item.plannable_type !== 'string' || !GRADED_TYPES.has(item.plannable_type)) return null
  const plannable = item.plannable
  if (!isObj(plannable)) return null
  const id = assignmentId(item.plannable_type, item, plannable)
  if (!id || isDone(item)) return null
  const due = typeof plannable.due_at === 'string' ? new Date(plannable.due_at) : null
  if (!due || Number.isNaN(due.getTime())) return null
  const title = cleanPart(plannable.title) || 'Assignment'
  const course = cleanPart(item.context_name)
  const ev: IcsEvent = {
    uid: `event-assignment-${id}`,
    summary: course ? `${title} [${course}]` : title,
    start: fromDate(due),
    allDay: false,
    exdates: [],
    transparent: false,
  }
  const url = linkOf(item, plannable, origin)
  if (url) ev.url = url
  return ev
}

/** `items` is the parsed JSON of one or more planner pages joined together. Anything unexpected is skipped. */
export function plannerItemsToEvents(items: unknown, origin: string): IcsEvent[] {
  if (!Array.isArray(items)) return []
  const seen = new Set<string>()
  const out: IcsEvent[] = []
  for (const item of items) {
    const ev = toEvent(item, origin)
    if (!ev || seen.has(ev.uid)) continue
    seen.add(ev.uid)
    out.push(ev)
  }
  return out
}
