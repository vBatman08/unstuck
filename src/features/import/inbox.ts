// The waiting list: Canvas assignments the person has not decided about yet. Nothing here is scheduled.
// A small zustand store saved in localStorage under unstuck:inbox, kept in step across tabs with the storage event.
import { useMemo } from 'react'
import { create } from 'zustand'
import { nowLocal } from '../../engine/time'
import { useNow, useStore } from '../../store'
import type { Course, ISODateTime, Task, TaskKind } from '../../types'
import type { InboxItem } from './triage'

export const INBOX_KEY = 'unstuck:inbox'
const MAX_ITEMS = 500
const KINDS: readonly TaskKind[] = ['homework', 'project', 'test']

const isStr = (v: unknown): v is string => typeof v === 'string'

/** Read the saved text. Anything that is not shaped right is skipped; a bad file gives an empty list. */
export function parseInbox(raw: string | null): InboxItem[] {
  try {
    if (!raw) return []
    const v: unknown = JSON.parse(raw)
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return []
    const list = (v as Record<string, unknown>).items
    if (!Array.isArray(list)) return []
    const out: InboxItem[] = []
    const seen = new Set<string>()
    for (const x of list as unknown[]) {
      if (typeof x !== 'object' || x === null || Array.isArray(x)) continue
      const o = x as Record<string, unknown>
      if (!isStr(o.uid) || o.uid === '' || seen.has(o.uid)) continue
      if (!isStr(o.title) || !isStr(o.due) || !isStr(o.originalDue)) continue
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(o.due) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(o.originalDue)) continue
      const kind = KINDS.find((k) => k === o.kind)
      if (!kind) continue
      if (typeof o.estMin !== 'number' || !Number.isFinite(o.estMin) || o.estMin <= 0) continue
      seen.add(o.uid)
      const item: InboxItem = { uid: o.uid, title: o.title, due: o.due, originalDue: o.originalDue, kind, estMin: Math.round(o.estMin) }
      if (isStr(o.courseName) && o.courseName !== '') item.courseName = o.courseName
      if (isStr(o.courseId)) item.courseId = o.courseId
      out.push(item)
      if (out.length >= MAX_ITEMS) break
    }
    return out
  } catch {
    return []
  }
}

/**
 * What is really waiting: items whose uid is now a task or whose due time has passed are dropped.
 * `keep` lists uids that stay even when past (the ones the person asked to go through anyway).
 */
export function pruneInbox(
  items: readonly InboxItem[],
  tasks: readonly Pick<Task, 'source'>[],
  now: ISODateTime,
  keep?: ReadonlySet<string>,
  /** When given, an item whose class no longer exists goes back to "class not chosen". */
  courses?: readonly Pick<Course, 'id'>[],
): InboxItem[] {
  const taken = new Set<string>()
  for (const t of tasks) if (t.source.uid) taken.add(t.source.uid)
  const ids = courses ? new Set(courses.map((c) => c.id)) : undefined
  const out: InboxItem[] = []
  for (const i of items) {
    if (taken.has(i.uid) || !(i.due >= now || keep?.has(i.uid) === true)) continue
    if (ids && i.courseId && !ids.has(i.courseId)) {
      const rest = { ...i }
      delete rest.courseId
      out.push(rest)
    } else out.push(i)
  }
  return out
}

/** Soonest due first; ties by title. */
export function byDue(items: readonly InboxItem[]): InboxItem[] {
  return [...items].sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.title.localeCompare(b.title)))
}

/**
 * Items added again replace the ones with the same uid. Over the cap, items already past due go first (oldest due first),
 * and nothing due in the future is dropped while a past one remains. Then the oldest on the list go.
 */
export function mergeItems(items: readonly InboxItem[], add: readonly InboxItem[], now: ISODateTime = nowLocal(), max = MAX_ITEMS): InboxItem[] {
  const uids = new Set(add.map((i) => i.uid))
  const all = [...items.filter((i) => !uids.has(i.uid)), ...add]
  let extra = all.length - max
  if (extra <= 0) return all
  const drop = new Set<InboxItem>()
  const past = all.filter((i) => i.due < now).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0))
  for (const i of past) {
    if (extra <= 0) break
    drop.add(i)
    extra--
  }
  for (const i of all) {
    if (extra <= 0) break
    if (!drop.has(i)) {
      drop.add(i)
      extra--
    }
  }
  return all.filter((i) => !drop.has(i))
}

function load(): InboxItem[] {
  try {
    return typeof localStorage === 'undefined' ? [] : parseInbox(localStorage.getItem(INBOX_KEY))
  } catch {
    return []
  }
}

function save(items: InboxItem[]): void {
  try {
    if (items.length === 0) localStorage.removeItem(INBOX_KEY)
    else localStorage.setItem(INBOX_KEY, JSON.stringify({ v: 1, items }))
  } catch {
    // storage blocked: the list just lives until the page closes
  }
}

export interface InboxState {
  items: InboxItem[]
  /** Goes up every time the list is cleared (the plan was erased or replaced). An open walk-through watches it and forgets its history. */
  epoch: number
  /** Put assignments on the list (same uid replaces). Old items that are now tasks are dropped on the way. */
  add(items: InboxItem[]): void
  /** Drop what is now a task or past due, in the saved list too. */
  tidy(): void
  /** Take these uids off the list. */
  remove(uids: readonly string[]): void
  /** Change items in place. */
  patch(fn: (item: InboxItem) => InboxItem): void
  /** Empty the list (the plan was erased or replaced). */
  clear(): void
}

export const useInbox = create<InboxState>()((set, get) => {
  const write = (items: InboxItem[]) => {
    set({ items })
    save(items)
  }
  return {
    items: load(),
    epoch: 0,
    add(items) {
      const { tasks, courses } = useStore.getState().state
      write(mergeItems(pruneInbox(get().items, tasks, '0000-01-01T00:00', undefined, courses), items))
    },
    tidy() {
      const { tasks, courses } = useStore.getState().state
      const before = get().items
      const kept = pruneInbox(before, tasks, nowLocal(), undefined, courses)
      if (kept.length !== before.length || kept.some((i, k) => i !== before[k])) write(kept)
    },
    remove(uids) {
      const gone = new Set(uids)
      write(get().items.filter((i) => !gone.has(i.uid)))
    },
    patch(fn) {
      write(get().items.map(fn))
    },
    clear() {
      set({ epoch: get().epoch + 1 })
      write([])
    },
  }
})

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== INBOX_KEY && e.key !== null) return
    useInbox.setState({ items: e.newValue === null || e.key === null ? load() : parseInbox(e.newValue) })
  })
}

/** The waiting list as it should be shown now. Pass the uids that must stay even when past due. */
export function useWaiting(keep?: ReadonlySet<string>): InboxItem[] {
  const items = useInbox((s) => s.items)
  const tasks = useStore((s) => s.state.tasks)
  const courses = useStore((s) => s.state.courses)
  const now = useNow()
  return useMemo(() => byDue(pruneInbox(items, tasks, now, keep, courses)), [items, tasks, courses, now, keep])
}

/** Same, read once (not reactive). */
export function readWaiting(keep?: ReadonlySet<string>): InboxItem[] {
  const { tasks, courses } = useStore.getState().state
  return byDue(pruneInbox(useInbox.getState().items, tasks, nowLocal(), keep, courses))
}
