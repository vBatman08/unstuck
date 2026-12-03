// Stopwatch on a monotonic clock (performance.now), so it never touches wall-clock Date APIs.
// It only measures; whatever uses it decides what to log.
import { useCallback, useEffect, useRef, useState } from 'react'

export function useStopwatch() {
  const base = useRef(0)
  const startedAt = useRef<number | undefined>(undefined)
  const [elapsedMs, setElapsedMs] = useState(0)
  const [running, setRunning] = useState(false)

  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      if (startedAt.current !== undefined) setElapsedMs(base.current + performance.now() - startedAt.current)
    }, 250)
    return () => window.clearInterval(id)
  }, [running])

  const start = useCallback(() => {
    startedAt.current = performance.now()
    setRunning(true)
  }, [])
  const pause = useCallback(() => {
    if (startedAt.current !== undefined) {
      base.current += performance.now() - startedAt.current
      setElapsedMs(base.current)
    }
    startedAt.current = undefined
    setRunning(false)
  }, [])

  return { elapsedSec: Math.floor(elapsedMs / 1000), running, start, pause }
}
