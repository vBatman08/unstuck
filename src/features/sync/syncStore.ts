// Small store for Canvas checks. Not AppState: "last checked" lives in localStorage under unstuck:sync,
// the pending banner lives in memory only. Nothing here ever writes tasks.
import { create } from 'zustand'
import type { ImportCandidate } from '../../types'

// Same value as IS_EXTENSION in src/ext/env.ts, written inline so the bundler can drop extension-only code from the website build.
const IS_EXTENSION = import.meta.env.VITE_TARGET === 'extension'

export const SYNC_KEY = 'unstuck:sync'
/** Where the extension keeps the connected Canvas address (outside AppState, never in a backup). */
export const CANVAS_KEY = 'unstuck:canvas'
/** Source id (in lastChecked and Pending.feedId) for checks that read Canvas with the browser's login. */
export const CANVAS_SESSION_ID = 'canvas-session'

export interface CanvasSession {
  origin: string
  name?: string
}

/** Read a saved Canvas connection from its stored text; null when missing or not shaped right. */
export function parseCanvasSession(raw: string | null): CanvasSession | null {
  try {
    if (!raw) return null
    const v: unknown = JSON.parse(raw)
    if (typeof v !== 'object' || v === null) return null
    const o = v as Record<string, unknown>
    if (typeof o.origin !== 'string' || !/^https?:\/\/[^/\s]+$/.test(o.origin)) return null
    return typeof o.name === 'string' && o.name !== '' ? { origin: o.origin, name: o.name } : { origin: o.origin }
  } catch {
    return null
  }
}

function loadSession(): CanvasSession | null {
  if (!IS_EXTENSION) return null
  try {
    return typeof localStorage === 'undefined' ? null : parseCanvasSession(localStorage.getItem(CANVAS_KEY))
  } catch {
    return null
  }
}

export interface Pending {
  feedId: string
  candidates: ImportCandidate[]
  newCount: number
  changedCount: number
  /** diffSignature of the candidates; a dismissed banner stays hidden until this changes. */
  signature: string
}

interface Saved {
  lastChecked: Record<string, number>
  limitDay: string | null
}

export interface SyncState extends Saved {
  /** The connected Canvas (extension only); always null on the website. Kept in step by src/ext/canvas/session.ts. */
  session: CanvasSession | null
  pending: Pending | null
  dismissedSignature: string | null
  /** A check is running (manual or automatic): never two at once. */
  checking: boolean
  /** The banner's Review was pressed: the Import section opens the review on its next render. */
  reviewRequested: boolean
  /** The waiting banner's "Go through them" was pressed: the Import section opens the walk-through on its next render. */
  walkRequested: boolean
  markChecked(feedId: string, at: number): void
  /** Stop automatic checks for the rest of this UTC day. */
  markLimited(day: string): void
  setPending(p: Pending | null): void
  setSession(s: CanvasSession | null): void
  /** Forget "last checked" for one source (and its banner, if that is what it shows). */
  forgetSource(id: string): void
  dismiss(): void
  setChecking(v: boolean): void
  requestReview(): void
  clearReviewRequest(): void
  requestWalk(): void
  clearWalkRequest(): void
  /** Forget everything kept for checks (part of "Erase everything"). */
  forget(): void
}

function load(): Saved {
  const empty: Saved = { lastChecked: {}, limitDay: null }
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(SYNC_KEY)
    if (!raw) return empty
    const v: unknown = JSON.parse(raw)
    if (typeof v !== 'object' || v === null) return empty
    const o = v as Record<string, unknown>
    const lastChecked: Record<string, number> = {}
    if (typeof o.lastChecked === 'object' && o.lastChecked !== null) {
      for (const [k, n] of Object.entries(o.lastChecked)) if (typeof n === 'number' && Number.isFinite(n)) lastChecked[k] = n
    }
    return { lastChecked, limitDay: typeof o.limitDay === 'string' ? o.limitDay : null }
  } catch {
    return empty
  }
}

function save(s: Saved): void {
  try {
    localStorage.setItem(SYNC_KEY, JSON.stringify({ lastChecked: s.lastChecked, limitDay: s.limitDay }))
  } catch {
    // storage blocked: checks just start over next time
  }
}

export const useSync = create<SyncState>()((set, get) => ({
  ...load(),
  session: loadSession(),
  pending: null,
  dismissedSignature: null,
  checking: false,
  reviewRequested: false,
  walkRequested: false,
  markChecked(feedId, at) {
    const lastChecked = { ...get().lastChecked, [feedId]: at }
    set({ lastChecked })
    save({ lastChecked, limitDay: get().limitDay })
  },
  markLimited(day) {
    set({ limitDay: day })
    save({ lastChecked: get().lastChecked, limitDay: day })
  },
  setPending: (pending) => set({ pending }),
  setSession: (session) => set({ session }),
  forgetSource(id) {
    const lastChecked = { ...get().lastChecked }
    delete lastChecked[id]
    set((s) => ({ lastChecked, pending: s.pending?.feedId === id ? null : s.pending }))
    save({ lastChecked, limitDay: get().limitDay })
  },
  dismiss: () => set((s) => ({ dismissedSignature: s.pending?.signature ?? null })),
  setChecking: (checking) => set({ checking }),
  requestReview: () => set({ reviewRequested: true }),
  clearReviewRequest: () => set({ reviewRequested: false }),
  requestWalk: () => set({ walkRequested: true }),
  clearWalkRequest: () => set({ walkRequested: false }),
  forget() {
    try {
      localStorage.removeItem(SYNC_KEY)
    } catch {
      // storage blocked: nothing to remove
    }
    set({ lastChecked: {}, limitDay: null, pending: null, dismissedSignature: null })
  },
}))
