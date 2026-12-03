// useIsNarrow(): true on phone-width screens (max-width 599px). SSR-safe (false without a window)
// and updates when the window is resized or the phone is rotated.
//   const narrow = useIsNarrow()    // e.g. collapse later days when narrow
import { useSyncExternalStore } from 'react'

const QUERY = '(max-width: 599px)'

function subscribe(cb: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const mq = window.matchMedia(QUERY)
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}

function snapshot(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia(QUERY).matches
}

export function useIsNarrow(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false)
}
