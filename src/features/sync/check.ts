// One Canvas check: fetch the saved link, parse it with the import code, and work out what is worth reviewing.
// It records "last checked" and sets or clears the banner's pending list. It never writes tasks.
import { canvasCandidates, parseIcs } from '../../engine/ics'
import { nowLocal } from '../../engine/time'
import { FeedLimitError, fetchFeed } from '../../lib/fetchFeed'
import { useStore } from '../../store'
import type { CalendarFeed, ImportCandidate } from '../../types'
import { diffFeed, diffSignature } from './diff'
import { utcDay } from './schedule'
import { useSync } from './syncStore'

export type CheckResult =
  | { kind: 'busy' } // another check was already running; nothing was done
  | { kind: 'empty' } // the feed has no assignments in it
  | { kind: 'nothing' } // nothing new, nothing changed
  | { kind: 'review'; candidates: ImportCandidate[]; newCount: number; changedCount: number }

/** Run one check. Only automatic checks (setBanner true) set the banner's pending list. Every attempt, failed or not, counts as "last checked" so a broken link waits a full interval. Throws what fetchFeed throws (including FeedLimitError, which also stops automatic checks today). */
export async function checkCanvasFeed(feed: CalendarFeed, opts: { setBanner: boolean }): Promise<CheckResult> {
  const sync = useSync.getState()
  if (!feed.url || sync.checking) return { kind: 'busy' }
  sync.setChecking(true)
  try {
    const text = await fetchFeed(feed.url)
    const state = useStore.getState().state
    const all = canvasCandidates(parseIcs(text), state, nowLocal())
    sync.markChecked(feed.id, Date.now())
    if (all.length === 0) return { kind: 'empty' }
    const diff = diffFeed(all, state)
    if (diff.candidates.length === 0) {
      if (useSync.getState().pending?.feedId === feed.id) sync.setPending(null)
      return { kind: 'nothing' }
    }
    if (!opts.setBanner) return { kind: 'review', ...diff }
    sync.setPending({
      feedId: feed.id,
      candidates: diff.candidates,
      newCount: diff.newCount,
      changedCount: diff.changedCount,
      signature: diffSignature(diff.candidates),
    })
    return { kind: 'review', ...diff }
  } catch (e) {
    useSync.getState().markChecked(feed.id, Date.now())
    if (e instanceof FeedLimitError) useSync.getState().markLimited(utcDay(Date.now()))
    throw e
  } finally {
    useSync.getState().setChecking(false)
  }
}
