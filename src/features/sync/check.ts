// One Canvas check: read the events from a source (the saved link, or the browser's Canvas login), use the import code
// to work out what is worth reviewing. Both sources share one code path. It records "last checked" and sets or clears the banner's pending list. It never writes tasks.
import { canvasCandidates, type IcsEvent, parseIcs } from '../../engine/ics'
import { nowLocal } from '../../engine/time'
import { FeedLimitError, fetchFeed } from '../../lib/fetchFeed'
import { useStore } from '../../store'
import type { CalendarFeed, ImportCandidate } from '../../types'
import { readWaiting } from '../import/inbox'
import { tidyCandidates } from '../import/tidyTitle'
import { diffFeed, diffSignature } from './diff'
import { utcDay } from './schedule'
import { useSync } from './syncStore'

export type CheckResult =
  | { kind: 'busy' } // another check was already running; nothing was done
  | { kind: 'empty' } // the feed has no assignments in it
  /** nothing new, nothing changed. all: everything in the source, so past assignments can still be offered. events: the raw calendar events, for the classes list. */
  | { kind: 'nothing'; all: ImportCandidate[]; events: IcsEvent[] }
  /** candidates: what is worth a banner (new and moved). all: everything in the source, tidied, for opening the import. */
  | { kind: 'review'; candidates: ImportCandidate[]; all: ImportCandidate[]; events: IcsEvent[]; newCount: number; changedCount: number }

/** Where a check reads from: an id for "last checked" and the banner, and a loader that gives the events. */
export interface CheckSource {
  id: string
  load(): Promise<IcsEvent[]>
}

/** Run one check from a source. Only automatic checks (setBanner true) set the banner's pending list. Every attempt, failed or not, counts as "last checked" so a broken link waits a full interval. Throws what fetchFeed throws (including FeedLimitError, which also stops automatic checks today). */
export async function runCheck(source: CheckSource, opts: { setBanner: boolean }): Promise<CheckResult> {
  const sync = useSync.getState()
  if (sync.checking) return { kind: 'busy' }
  sync.setChecking(true)
  try {
    const events = await source.load()
    const state = useStore.getState().state
    const all = tidyCandidates(canvasCandidates(events, state, nowLocal()), state.courses)
    sync.markChecked(source.id, Date.now())
    if (all.length === 0) return { kind: 'empty' }
    // Assignments already waiting do not count as new.
    const diff = diffFeed(all, state, new Set(readWaiting().map((i) => i.uid)))
    if (diff.candidates.length === 0) {
      if (useSync.getState().pending?.feedId === source.id) sync.setPending(null)
      return { kind: 'nothing', all, events }
    }
    if (!opts.setBanner) return { kind: 'review', all, events, ...diff }
    sync.setPending({
      feedId: source.id,
      candidates: diff.candidates,
      newCount: diff.newCount,
      changedCount: diff.changedCount,
      signature: diffSignature(diff.candidates),
    })
    return { kind: 'review', all, events, ...diff }
  } catch (e) {
    useSync.getState().markChecked(source.id, Date.now())
    if (e instanceof FeedLimitError) useSync.getState().markLimited(utcDay(Date.now()))
    throw e
  } finally {
    useSync.getState().setChecking(false)
  }
}

/** The saved-link source: fetch the link through the relay and parse the file. */
export function feedSource(feed: CalendarFeed & { url: string }): CheckSource {
  return { id: feed.id, load: async () => parseIcs(await fetchFeed(feed.url)) }
}

/** Check a saved Canvas link. Same behaviour as before the signed-in source existed. */
export function checkCanvasFeed(feed: CalendarFeed, opts: { setBanner: boolean }): Promise<CheckResult> {
  if (!feed.url) return Promise.resolve({ kind: 'busy' })
  return runCheck(feedSource({ ...feed, url: feed.url }), opts)
}
