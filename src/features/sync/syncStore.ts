// Small store for Canvas checks. Not AppState: "last checked" lives in localStorage under unstuck:sync,
// the pending banner lives in memory only. Nothing here ever writes tasks.
import { create } from 'zustand'
import type { ImportCandidate } from '../../types'

export const SYNC_KEY = 'unstuck:sync'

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
  pending: Pending | null
  dismissedSignature: string | null
  /** A check is running (manual or automatic): never two at once. */
  checking: boolean
  /** The banner's Review was pressed: the Import section opens the review on its next render. */
  reviewRequested: boolean
  markChecked(feedId: string, at: number): void
  /** Stop automatic checks for the rest of this UTC day. */
  markLimited(day: string): void
  setPending(p: Pending | null): void
  dismiss(): void
  setChecking(v: boolean): void
  requestReview(): void
  clearReviewRequest(): void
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
  pending: null,
  dismissedSignature: null,
  checking: false,
  reviewRequested: false,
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
  dismiss: () => set((s) => ({ dismissedSignature: s.pending?.signature ?? null })),
  setChecking: (checking) => set({ checking }),
  requestReview: () => set({ reviewRequested: true }),
  clearReviewRequest: () => set({ reviewRequested: false }),
  forget() {
    try {
      localStorage.removeItem(SYNC_KEY)
    } catch {
      // storage blocked: nothing to remove
    }
    set({ lastChecked: {}, limitDay: null, pending: null, dismissedSignature: null })
  },
}))
