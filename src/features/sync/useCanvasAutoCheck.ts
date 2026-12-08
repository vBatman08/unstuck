// Supporters only: check the Canvas login (extension, when connected; it wins) or else the saved Canvas link when the app opens (if the last check was over 30 minutes ago),
// then every 60 minutes while the tab is visible. Quiet: failures are ignored, except that hitting the daily
// limit (links only) stops checks until tomorrow. It never saves anything; it only sets the banner's pending list.
import { useEffect } from 'react'
import { dateOf, nowLocal } from '../../engine/time'
import { isSupporter, useAccount } from '../../lib/account'
import { parseIcs } from '../../engine/ics'
import { FeedLimitError, fetchFeed, relayAvailable } from '../../lib/fetchFeed'
import { useStore } from '../../store'
import type { CalendarFeed } from '../../types'
import { type AutoFailure, shouldAutoCheck } from './autoCheck'
import { runCheck } from './check'
import { dueHourly, dueOnOpen, msUntilNext, utcDay } from './schedule'
import { CANVAS_SESSION_ID, useSync } from './syncStore'

// Same value as IS_EXTENSION in src/ext/env.ts, written inline so the bundler can drop extension-only code from the website build.
const IS_EXTENSION = import.meta.env.VITE_TARGET === 'extension'

/** The saved Canvas link the Import section uses: the first one. */
export function savedCanvasFeed(feeds: CalendarFeed[]): CalendarFeed | undefined {
  return feeds.find((f) => f.kind === 'canvas' && !!f.url)
}

/** The last automatic check of a saved link that failed (not a daily limit). In memory only; a manual check ignores it. */
let autoFailure: AutoFailure | null = null

/** Extension only: check Canvas with the browser's login. Loaded lazily so the website bundle never contains it. */
async function checkSession(): Promise<void> {
  if (import.meta.env.VITE_TARGET !== 'extension') return
  const { checkCanvasSession } = await import('../../ext/canvas/sync')
  await checkCanvasSession({ setBanner: true })
}

export function useCanvasAutoCheck(): void {
  const account = useAccount((s) => s.account)
  const supporter = isSupporter(account, dateOf(nowLocal()))
  const feedId = useStore((s) => savedCanvasFeed(s.state.feeds)?.id)
  const viaSession = useSync((s) => IS_EXTENSION && s.session !== null)

  useEffect(() => {
    if (!supporter) return
    if (!viaSession && (!relayAvailable() || !feedId)) return
    // The Canvas login wins over a saved link. It has no relay and no daily limit.
    const sourceId = viaSession ? CANVAS_SESSION_ID : (feedId as string)

    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false

    const feed = () => useStore.getState().state.feeds.find((f) => f.id === feedId)
    const last = () => useSync.getState().lastChecked[sourceId]
    const limitedToday = () => useSync.getState().limitDay === utcDay(Date.now())

    const schedule = () => {
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
      if (stopped || document.visibilityState !== 'visible') return
      timer = setTimeout(() => void run(dueHourly), Math.max(1000, msUntilNext(last(), Date.now())))
    }

    const run = async (due: typeof dueHourly) => {
      const f = viaSession ? undefined : feed()
      if (stopped || (!viaSession && !f?.url) || document.visibilityState !== 'visible') return
      if (!viaSession && limitedToday()) {
        // Wake up at the next UTC midnight, when the daily count starts over.
        if (timer !== undefined) clearTimeout(timer)
        const n = new Date()
        const midnight = Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate() + 1)
        timer = setTimeout(() => void run(dueHourly), Math.max(1000, midnight - Date.now()) + 1000)
        return
      }
      if (!isSupporter(useAccount.getState().account, dateOf(nowLocal()))) return
      if (due(last(), Date.now()) && (viaSession || shouldAutoCheck(autoFailure, f?.url, Date.now()))) {
        try {
          if (viaSession) await checkSession()
          else if (f?.url) {
            // Automatic checks never retry on their own, so a broken link costs one failed try per check.
            const url = f.url
            const r = await runCheck({ id: f.id, load: async () => parseIcs(await fetchFeed(url, { retry: false })) }, { setBanner: true })
            if (r.kind !== 'busy') autoFailure = null
          }
        } catch (e) {
          // Silent. A limit error has already stopped checks for today; any other failure pauses this link for 6 hours.
          if (!viaSession && f?.url && !(e instanceof FeedLimitError)) autoFailure = { url: f.url, at: Date.now() }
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
  }, [supporter, feedId, viaSession])
}
