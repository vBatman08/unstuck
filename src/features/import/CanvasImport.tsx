// Section A: assignments from Canvas.
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { canvasCandidates, type IcsEvent, parseIcs } from '../../engine/ics'
import { fmtDue } from '../../engine/time'
import { FeedLimitError, type LimitScope, relayAvailable } from '../../lib/fetchFeed'
import { useNow, useStore } from '../../store'
import { type CheckResult, checkCanvasFeed } from '../sync/check'
import { relativeTime } from '../sync/schedule'
import { CANVAS_SESSION_ID, type Pending, useSync } from '../sync/syncStore'
import type { CalendarFeed, ImportCandidate } from '../../types'
import { Button, Disclosure, Stack, Tag, Text, useToast } from '../../ui'
import { FeedSource } from './FeedSource'
import { FileButton } from './FileButton'
import { LimitNote } from './LimitNote'
import { classesFound, type ClassRow } from './classesFound'
import { readWaiting, useWaiting } from './inbox'
import { ImportWalk } from './ImportWalk'
import { addPast, startImport } from './startImport'
import { tidyCandidates } from './tidyTitle'

const RELAY = relayAvailable()

/** "3 hours ago" from this device's last check, else from the last import, else "never". */
function lastChecked(checkedAt: number | undefined, lastImported: string | undefined): string {
  const at = checkedAt ?? (lastImported ? new Date(lastImported).getTime() : NaN)
  return Number.isFinite(at) ? relativeTime(at, Date.now()) : 'never'
}

export interface CanvasImportProps {
  /** Extension only: a card shown first (above the saved-link and file options) while no review is open. It can open the review with candidates it found. */
  top?: (api: { openSessionCandidates: (candidates: ImportCandidate[], events?: IcsEvent[]) => boolean }) => ReactNode
}

export function CanvasImport({ top }: CanvasImportProps = {}) {
  const now = useNow()
  const state = useStore((s) => s.state)
  const act = useStore((s) => s.act)
  const toast = useToast()
  const [walking, setWalking] = useState(false)
  /** New assignments that were already past: left out until "Go through them too". */
  const [past, setPast] = useState<ImportCandidate[]>([])
  /** Past ones that were added: they stay listed although they are past due. */
  const [keep, setKeep] = useState<ReadonlySet<string>>(() => new Set())
  /** Every class the last import found; stays until the next import. */
  const [found, setFound] = useState<ClassRow[]>([])
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [limited, setLimited] = useState<LimitScope | null>(null)
  const [note, setNote] = useState('')
  /** Said when "Go through them too" could not add every past assignment. */
  const [capNote, setCapNote] = useState('')
  const waitRef = useRef<HTMLDivElement>(null)
  const [refocus, setRefocus] = useState(false)
  const feed = state.feeds.find((f) => f.kind === 'canvas')
  const checkedAt = useSync((s) => (feed ? s.lastChecked[feed.id] : undefined))
  const checkingNow = useSync((s) => s.checking)
  const reviewRequested = useSync((s) => s.reviewRequested)
  const walkRequested = useSync((s) => s.walkRequested)
  const waiting = useWaiting(keep)

  const NOTHING_FOUND = 'No assignments found in that file. Check that it is your Canvas calendar feed, and that it has assignments with due dates.'

  /**
   * Candidates must be tidied already. Saves moved due dates, puts new ones on the waiting list, opens the walk-through.
   * `fromCheck` (a check of Canvas, not a file): when nothing is new it only says so. Returns whether anything was shown.
   */
  const openCandidates = (candidates: ImportCandidate[], url?: string, session = false, fromCheck = session, events?: IcsEvent[]): boolean => {
    setFound(classesFound(candidates, useStore.getState().state, new Set(readWaiting().map((i) => i.uid)), events))
    setError('')
    setNote('')
    setCapNote('')
    setLimited(null)
    const r = startImport(candidates, { url, session })
    if (r.empty) {
      setError(NOTHING_FOUND)
      return true
    }
    setPast(r.past)
    setKeep(new Set())
    if (r.updated > 0) toast.show(`Updated ${r.updated} due ${r.updated === 1 ? 'date' : 'dates'}`)
    const quiet = fromCheck && r.added === 0 && r.updated === 0 && r.past.length === 0
    const walk = r.waiting > 0 && !quiet
    if (walk) setWalking(true)
    const shown = walk || r.updated > 0 || r.past.length > 0
    if (!shown && !session) setNote('Nothing new in Canvas.')
    return shown
  }

  const open = (text: string, url?: string) => {
    const events = parseIcs(text)
    return openCandidates(tidyCandidates(canvasCandidates(events, state, now), state.courses), url, false, false, events)
  }

  /**
   * The main page banner's "Review": check Canvas again rather than trust the list the banner was made from, which may be old.
   * When the check cannot run (offline, limit reached), fall back to that list without anything that is a task by now.
   */
  const review = async (p: Pending) => {
    const isSession = p.feedId === CANVAS_SESSION_ID
    setError('')
    setNote('')
    setLimited(null)
    setChecking(true)
    try {
      let r: CheckResult | undefined
      if (isSession) {
        if (import.meta.env.VITE_TARGET === 'extension') {
          const { checkCanvasSession } = await import('../../ext/canvas/sync')
          r = await checkCanvasSession({ setBanner: false })
        }
      } else if (feed?.url) {
        r = await checkCanvasFeed(feed, { setBanner: false })
      }
      if (r?.kind === 'review' || r?.kind === 'nothing') {
        openCandidates(r.all, isSession ? undefined : feed?.url, isSession, true, r.events)
        return
      }
      if (r?.kind === 'empty') {
        setError(NOTHING_FOUND)
        return
      }
    } catch (e) {
      if (e instanceof FeedLimitError) setLimited(e.scope)
    } finally {
      setChecking(false)
    }
    const taken = new Set(useStore.getState().state.tasks.map((t) => t.source.uid))
    const left = p.candidates.filter((c) => !taken.has(c.uid))
    if (left.length === 0) setNote('Nothing new in Canvas.')
    else openCandidates(left, isSession ? undefined : feed?.url, isSession, true)
  }

  // The main page banner's "Review": open the import with what Canvas has now.
  useEffect(() => {
    if (!reviewRequested) return
    useSync.getState().clearReviewRequest()
    const p = useSync.getState().pending
    if (p && (p.feedId === CANVAS_SESSION_ID || feed?.url)) void review(p)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewRequested])

  // The waiting banner's "Go through them": open the walk-through with what is waiting.
  useEffect(() => {
    if (!walkRequested) return
    useSync.getState().clearWalkRequest()
    setWalking(true)
  }, [walkRequested])

  const recheck = async () => {
    if (!feed?.url) return
    setError('')
    setNote('')
    setLimited(null)
    setChecking(true)
    try {
      const r = await checkCanvasFeed(feed, { setBanner: false })
      if (r.kind === 'review' || r.kind === 'nothing') openCandidates(r.all, feed.url, false, true, r.events)
      else if (r.kind === 'empty') setError(NOTHING_FOUND)
    } catch (e) {
      if (e instanceof FeedLimitError) setLimited(e.scope)
      else setError(e instanceof Error ? e.message : "Couldn't reach the feed. Upload the file instead.")
    } finally {
      setChecking(false)
    }
  }

  // After "Stop for now" the walk is gone: keep the keyboard on the button that opens it again.
  useEffect(() => {
    if (!refocus || walking) return
    setRefocus(false)
    waitRef.current?.querySelector<HTMLElement>('button')?.focus()
  }, [refocus, walking])

  const removeFeed = (saved: CalendarFeed) => {
    act.removeFeed({ id: saved.id })
    useSync.getState().setPending(null)
    toast.show('Saved link removed', { action: { label: 'Undo', onClick: () => act.addFeed(saved) } })
  }

  return (
    <Stack gap={3}>
      {found.length > 0 ? <ClassesFound rows={found} /> : null}
      {past.length > 0 ? (
        <div className="imp-pastline">
          <Text variant="small" muted>
            {past.length} past {past.length === 1 ? 'assignment' : 'assignments'} left out.
          </Text>
          <Button
            variant="secondary"
            size="tiny"
            onClick={() => {
              const uids = addPast(past)
              setKeep((k) => new Set([...k, ...uids]))
              setCapNote(uids.length < past.length ? `Added ${uids.length} of ${past.length} past assignments. The list holds 500 at most.` : '')
              setPast([])
              setWalking(true)
            }}
          >
            Go through them too
          </Button>
        </div>
      ) : null}
      {capNote ? (
        <p className="imp-note" role="status">
          {capNote}
        </p>
      ) : null}
      {walking ? (
        <>
          <div>
            <h3 className="imp-h">Assignments from Canvas</h3>
            <Text variant="small" muted>
              Nothing is scheduled until you decide about it.
            </Text>
          </div>
          <ImportWalk keep={keep} onClose={(how) => {
              setWalking(false)
              if (how === 'stop') setRefocus(true)
            }} />
        </>
      ) : (
        <>
          {waiting.length > 0 ? (
            <div className="imp-checkline" ref={waitRef}>
              <Text>
                <strong>{waiting.length} Canvas {waiting.length === 1 ? 'assignment is' : 'assignments are'} waiting.</strong> Nothing is scheduled until you go through {waiting.length === 1 ? 'it' : 'them'}.
              </Text>
              <Button onClick={() => setWalking(true)}>Go through them</Button>
            </div>
          ) : null}
          {top ? top({ openSessionCandidates: (c, e) => openCandidates(c, undefined, true, true, e) }) : null}
          {feed?.url && RELAY ? (
            <div className="imp-checkline">
              <Text>
                <strong>{feed.label}</strong>
                {' · last checked '}
                {lastChecked(checkedAt, feed.lastImported)}
              </Text>
              <div className="imp-actions">
                <Button icon={<RefreshCw aria-hidden="true" />} disabled={checking || checkingNow} onClick={() => void recheck()}>
                  {checking ? 'Checking...' : 'Check Canvas now'}
                </Button>
                <Button variant="ghost" onClick={() => removeFeed(feed)}>
                  Remove saved link
                </Button>
              </div>
            </div>
          ) : feed?.url ? (
            <div className="imp-saved">
              <Text strong>Saved Canvas link</Text>
              <Text variant="small" muted>
                {feed.lastImported ? `Last checked ${fmtDue(feed.lastImported)}.` : 'Not checked yet.'} The link stays on this device.
              </Text>
              <div className="imp-actions">
                <a className="u-btn u-btn--secondary" href={feed.url.replace(/^webcal:/i, 'https:')} target="_blank" rel="noopener noreferrer">
                  Open the saved link
                </a>
                <FileButton
                  label="Upload a fresh .ics file"
                  accept=".ics,text/calendar,text/plain"
                  variant="primary"
                  onText={(t) => {
                    setError('')
                    open(t, feed.url)
                  }}
                  onError={setError}
                />
                <Button variant="ghost" onClick={() => removeFeed(feed)}>
                  Remove saved link
                </Button>
              </div>
              <Text variant="small" muted>
                Open the saved link. It downloads a new file ending in .ics. Upload that file here.
              </Text>
            </div>
          ) : null}
          {limited ? <LimitNote scope={limited} /> : null}
          {note ? (
            <p className="imp-note" role="status">
              {note}
            </p>
          ) : null}
          {error ? (
            <p className="imp-error" role="alert">
              {error}
            </p>
          ) : null}
          <FeedSource
            line={
              <>
                <strong>Assignments from Canvas</strong>
                {RELAY ? ': paste your calendar feed link or upload the file.' : ': upload your calendar file.'}
              </>
            }
            linkLabel="Canvas calendar feed link"
            fetchLabel="Get assignments"
            steps={
              RELAY ? (
                <Text variant="small">In Canvas, open Calendar, choose Calendar Feed, and copy the link. Paste it here. If you would rather not use a link, download the .ics file the same way and upload it.</Text>
              ) : (
                <Text variant="small">In Canvas, open Calendar, choose Calendar Feed, and copy the link. Open that link in your browser. It downloads a file ending in .ics. Upload that file here.</Text>
              )
            }
            onLoaded={open}
          />
        </>
      )}
    </Stack>
  )
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** The counts that are not zero, joined with " · ", and the plain lines where they apply. */
function rowLine(r: ClassRow): string {
  const parts: string[] = []
  if (r.fresh > 0) parts.push(`${r.fresh} new`)
  if (r.inPlan > 0) parts.push(`${r.inPlan} in your plan`)
  if (r.waiting > 0) parts.push(`${r.waiting} waiting`)
  if (r.past > 0) parts.push(`${r.past} past`)
  const assignments = r.fresh + r.inPlan + r.waiting + r.past
  if (assignments === 0 && r.eventsOnly > 0) parts.push(`${plural(r.eventsOnly, 'calendar event', 'calendar events')}, no assignments`)
  else if (r.fresh + r.inPlan + r.waiting === 0) parts.push('nothing due from today on')
  return parts.join(' \u00b7 ')
}

function ClassesFound({ rows }: { rows: ClassRow[] }) {
  return (
    <section className="imp-found" aria-label="Classes found">
      <Text strong>Classes found: {rows.filter((r) => !r.noClass).length}</Text>
      <ul className="imp-found-list">
        {rows.map((r) => (
          <li key={r.canvasName || '\u0000none'} className="imp-found-row">
            {r.existing && r.color !== undefined ? <Tag color={r.color}>{r.className}</Tag> : <span className="imp-found-tag">{r.className}</span>}
            {r.canvasName && r.canvasName !== r.className ? <span className="imp-found-canvas">{r.canvasName}</span> : null}
            <span className="imp-found-counts">{rowLine(r)}</span>
          </li>
        ))}
      </ul>
      <Disclosure summary="Is a class missing?" quiet>
        <Text variant="small" muted>
          Canvas only sends assignments that are published and have a due date. Ask the teacher, or add the work by hand.
        </Text>
      </Disclosure>
    </section>
  )
}
