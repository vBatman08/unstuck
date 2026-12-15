// Zustand store wrapping the pure reducers, persisted to localStorage.
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { reducers } from './engine/actions'
import { initialState } from './engine/initial'
import { buildMessages } from './engine/messages'
import { computeSchedule, rollover } from './engine/schedule'
import { dateOf, nowLocal } from './engine/time'
import { normalizeState } from './lib/backup'
import { SYNC_STOPPED_EVENT } from './lib/plansync/key'
import { saveWithSyncFallback } from './lib/plansync/saveGuard'
import type { AppState, CoachMessage, ISODateTime, Schedule } from './types'

const KEY = 'unstuck:v1'
const CORRUPT_KEY = 'unstuck:corrupt'

type Act = { [K in keyof typeof reducers]: (payload: Parameters<(typeof reducers)[K]>[1]) => void }

function loadState(): AppState {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(KEY)
  } catch {
    return initialState()
  }
  if (raw === null) return initialState()
  try {
    const res = normalizeState(JSON.parse(raw))
    if (res.ok) return res.state
  } catch {
    // fall through to the corrupt path
  }
  try {
    localStorage.setItem(CORRUPT_KEY, raw)
  } catch {
    // storage full or blocked: nothing more we can do
  }
  return initialState()
}

function saveState(state: AppState): void {
  try {
    // Storage full: if a sync record is taking the room, sync stops here and the plan is saved anyway.
    if (saveWithSyncFallback(localStorage, KEY, JSON.stringify(state)) === 'syncStopped') window.dispatchEvent(new Event(SYNC_STOPPED_EVENT))
  } catch {
    // storage blocked
  }
}

function withRollover(state: AppState, today: string): AppState {
  return state.lastRolloverDate === today ? state : rollover(state, today)
}

const act = {} as Act
const initial = withRollover(loadState(), dateOf(nowLocal()))

export const useStore = create<{ state: AppState; act: Act }>()((set) => {
  for (const key of Object.keys(reducers) as (keyof typeof reducers)[]) {
    const reducer = reducers[key] as (s: AppState, p: unknown) => AppState
    ;(act as Record<string, (p: unknown) => void>)[key] = (payload) =>
      set((s) => {
        const next = reducer(s.state, payload)
        return next === s.state ? s : { state: next }
      })
  }
  return { state: initial, act }
})

let persistAsked = false
function hasContent(s: AppState): boolean {
  return s.tasks.length > 0 || s.weeklyBlocks.length > 0 || Object.values(s.dayBlocks).some((b) => b.length > 0)
}

saveState(initial)
useStore.subscribe((s, prev) => {
  if (s.state === prev.state) return
  saveState(s.state)
  if (!persistAsked && !hasContent(prev.state) && hasContent(s.state)) {
    persistAsked = true
    try {
      void navigator.storage?.persist?.()
    } catch {
      // ignore
    }
  }
})

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || e.newValue === null) return
    try {
      const r = normalizeState(JSON.parse(e.newValue))
      if (r.ok) useStore.setState({ state: r.state })
    } catch {
      // ignore
    }
  })
}

/** Run rollover if the local date has moved on since the last run. */
function checkRollover(now: ISODateTime): void {
  const { state } = useStore.getState()
  const today = dateOf(now)
  if (state.lastRolloverDate === today) return
  useStore.setState({ state: rollover(state, today) })
}

function subscribeClock(onChange: () => void): () => void {
  const timer = setInterval(onChange, 15_000)
  const onVisible = () => {
    if (document.visibilityState === 'visible') onChange()
  }
  document.addEventListener('visibilitychange', onVisible)
  window.addEventListener('focus', onChange)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onVisible)
    window.removeEventListener('focus', onChange)
  }
}

/** Current local minute. Re-renders when the minute changes and on focus/visibility. */
export function useNow(): ISODateTime {
  const now = useSyncExternalStore(subscribeClock, nowLocal, nowLocal)
  useEffect(() => {
    checkRollover(now)
  }, [now])
  return now
}

export function useSchedule(): Schedule {
  const state = useStore((s) => s.state)
  const now = useNow()
  return useMemo(() => computeSchedule(state, now), [state, now])
}

export function useMessages(): CoachMessage[] {
  const state = useStore((s) => s.state)
  const now = useNow()
  const schedule = useSchedule()
  return useMemo(() => buildMessages(state, schedule, now), [state, schedule, now])
}
