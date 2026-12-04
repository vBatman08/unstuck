// Supporters only: check the saved Canvas link when the app opens (if the last check was over 30 minutes ago),
// then every 60 minutes while the tab is visible. Quiet: failures are ignored, except that hitting the daily
// limit stops checks until tomorrow. It never saves anything; it only sets the banner's pending list.
import { useEffect } from 'react'
import { dateOf, nowLocal } from '../../engine/time'
import { isSupporter, useAccount } from '../../lib/account'
import { relayAvailable } from '../../lib/fetchFeed'
import { useStore } from '../../store'
import type { CalendarFeed } from '../../types'
import { checkCanvasFeed } from './check'
import { dueHourly, dueOnOpen, msUntilNext, utcDay } from './schedule'
import { useSync } from './syncStore'

/** The saved Canvas link the Import section uses: the first one. */
export function savedCanvasFeed(feeds: CalendarFeed[]): CalendarFeed | undefined {
  return feeds.find((f) => f.kind === 'canvas' && !!f.url)
}

export function useCanvasAutoCheck(): void {
  const account = useAccount((s) => s.account)
  const supporter = isSupporter(account, dateOf(nowLocal()))
  const feedId = useStore((s) => savedCanvasFeed(s.state.feeds)?.id)

  useEffect(() => {
    if (!supporter || !relayAvailable() || !feedId) return

    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false

    const feed = () => useStore.getState().state.feeds.find((f) => f.id === feedId)
    const last = () => useSync.getState().lastChecked[feedId]
    const limitedToday = () => useSync.getState().limitDay === utcDay(Date.now())

    const schedule = () => {
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
      if (stopped || document.visibilityState !== 'visible') return
      timer = setTimeout(() => void run(dueHourly), Math.max(1000, msUntilNext(last(), Date.now())))
    }

    const run = async (due: typeof dueHourly) => {
      const f = feed()
      if (stopped || !f?.url || document.visibilityState !== 'visible') return
      if (limitedToday()) {
        // Wake up at the next UTC midnight, when the daily count starts over.
        if (timer !== undefined) clearTimeout(timer)
        const n = new Date()
        const midnight = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + 1)
        timer = setTimeout(() => void run(dueHourly), Math.max(1000, midnight - Date.now()) + 1000)
        return
      }
      if (!isSupporter(useAccount.getState().account, dateOf(nowLocal()))) return
      if (due(last(), Date.now())) {
        try {
          await checkCanvasFeed(f, { setBanner: true })
        } catch {
          // Silent. A limit error has already stopped checks for today.
        }
      }
      schedule()
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible') void run(dueHourly)
      else schedule()
    }

    void run(dueOnOpen)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopped = true
      if (timer !== undefined) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [supporter, feedId])
}
