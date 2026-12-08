// The reminder queue: pure helpers. The page (website) or the extension's service worker shows these.
import type { ISODateTime, Reminder } from '../../types'
import { addMinutes, minutesBetween, toDate } from '../../engine/time'

export const QUEUE_KEY = 'reminders:queue'
export const MAX_QUEUE = 40

export interface StoredItem {
  tag: string
  atMs: number
  title: string
  body: string
  url?: string
}
export interface StoredQueue {
  v: 1
  items: StoredItem[]
}

/**
 * Block reminders come `leadMin` minutes early ("Starts in 5 minutes." in place of "Starts now.").
 * A block less than `leadMin` minutes away keeps its time and "Starts now.". Other kinds are unchanged.
 */
export function headsUp(reminders: Reminder[], now: ISODateTime, leadMin = 5): Reminder[] {
  return reminders.map((r) => {
    if (r.kind !== 'blockStart') return r
    if (minutesBetween(now, r.at) < leadMin) return r
    return {
      ...r,
      at: addMinutes(r.at, -leadMin),
      body: r.body.replace(/Starts now\.$/, `Starts in ${leadMin} minutes.`),
    }
  })
}

/** How late a reminder may still be shown (the worker's rule too). */
export const LATE_MIN = 10

/**
 * Falling-behind "critical" reminders come with `at: now`, which changes every minute. Reuse the first `at`
 * seen for a tag while the tag stays in the list (`seen` is kept by the caller; gone tags are forgotten),
 * so the stored queue does not change every minute.
 */
export function stabilizeAt(reminders: Reminder[], seen: Map<string, ISODateTime>): Reminder[] {
  const present = new Set<string>()
  const out = reminders.map((r) => {
    if (r.kind !== 'fallingBehind' || !r.tag.startsWith('critical:')) return r
    present.add(r.tag)
    const first = seen.get(r.tag)
    if (first === undefined) {
      seen.set(r.tag, r.at)
      return r
    }
    return first === r.at ? r : { ...r, at: first }
  })
  for (const tag of [...seen.keys()]) if (!present.has(tag)) seen.delete(tag)
  return out
}

/**
 * Merge, drop ones more than 10 minutes past (a late one still reaches the worker), one per tag
 * (the first seen wins), soonest first, at most 40.
 */
export function buildQueue(base: Reminder[], extra: Reminder[], now: ISODateTime): Reminder[] {
  const oldest = addMinutes(now, -LATE_MIN)
  const seen = new Set<string>()
  const out: Reminder[] = []
  for (const r of [...base, ...extra]) {
    if (r.at < oldest || seen.has(r.tag)) continue
    seen.add(r.tag)
    out.push(r)
  }
  out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
  return out.slice(0, MAX_QUEUE)
}

export function toStored(queue: Reminder[]): StoredQueue {
  return {
    v: 1,
    items: queue.map((r) => {
      const item: StoredItem = { tag: r.tag, atMs: toDate(r.at).getTime(), title: r.title, body: r.body }
      if (r.url) item.url = r.url
      return item
    }),
  }
}

/** Reads what toStored wrote (or anything else). Bad entries are skipped; a bad whole value gives null. */
export function parseStored(value: unknown): StoredQueue | null {
  if (!value || typeof value !== 'object') return null
  const v = value as { v?: unknown; items?: unknown }
  if (v.v !== 1 || !Array.isArray(v.items)) return null
  const items: StoredItem[] = []
  for (const raw of v.items) {
    if (!raw || typeof raw !== 'object') continue
    const i = raw as Record<string, unknown>
    if (typeof i.tag !== 'string' || i.tag === '') continue
    if (typeof i.atMs !== 'number' || !Number.isFinite(i.atMs)) continue
    if (typeof i.title !== 'string' || typeof i.body !== 'string') continue
    const item: StoredItem = { tag: i.tag, atMs: i.atMs, title: i.title, body: i.body }
    if (typeof i.url === 'string' && i.url !== '') item.url = i.url
    items.push(item)
  }
  return { v: 1, items }
}
