// Section A: assignments from Canvas.
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import { canvasCandidates, parseIcs } from '../../engine/ics'
import { dateOf, fmtDue, newId } from '../../engine/time'
import { FeedLimitError, type LimitScope, relayAvailable } from '../../lib/fetchFeed'
import { navigate } from '../../lib/router'
import { useNow, useStore } from '../../store'
import { checkCanvasFeed } from '../sync/check'
import { relativeTime } from '../sync/schedule'
import { CANVAS_SESSION_ID, useSync } from '../sync/syncStore'
import type { CalendarFeed, EarlyDueRule, ImportCandidate } from '../../types'
import { Button, Stack, Text, useToast } from '../../ui'
import { FeedSource } from './FeedSource'
import { FileButton } from './FileButton'
import { LimitNote } from './LimitNote'
import { ImportReview, initialMapping, initialNewNames } from './ImportReview'
import { applyRule, planCourses, toCandidates, toRows } from './reviewState'
import type { ReviewRow } from './reviewState'

const RELAY = relayAvailable()

interface Review {
  rows: ReviewRow[]
  url?: string
  /** The rows came from the signed-in Canvas session, not a file or link: no saved link is created or touched. */
  session?: boolean
  mapping: Record<string, string>
  /** Short name for each Canvas class that becomes a new class. */
  newNames: Record<string, string>
  rule: EarlyDueRule
}

/** "3 hours ago" from this device's last check, else from the last import, else "never". */
function lastChecked(checkedAt: number | undefined, lastImported: string | undefined): string {
  const at = checkedAt ?? (lastImported ? new Date(lastImported).getTime() : NaN)
  return Number.isFinite(at) ? relativeTime(at, Date.now()) : 'never'
}

export interface CanvasImportProps {
  /** Extension only: a card shown first (above the saved-link and file options) while no review is open. It can open the review with candidates it found. */
  top?: (api: { openSessionCandidates: (candidates: ImportCandidate[]) => void }) => ReactNode
}

export function CanvasImport({ top }: CanvasImportProps = {}) {
  const now = useNow()
  const state = useStore((s) => s.state)
  const act = useStore((s) => s.act)
  const toast = useToast()
  const [review, setReview] = useState<Review | null>(null)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [limited, setLimited] = useState<LimitScope | null>(null)
  const [note, setNote] = useState('')
  const feed = state.feeds.find((f) => f.kind === 'canvas')
  const checkedAt = useSync((s) => (feed ? s.lastChecked[feed.id] : undefined))
  const checkingNow = useSync((s) => s.checking)
  const reviewRequested = useSync((s) => s.reviewRequested)
  const pending = useSync((s) => s.pending)

  const openCandidates = (candidates: ImportCandidate[], url?: string, session = false) => {
    const rule = state.settings.earlyDueRule
    const rows = applyRule(toRows(candidates), rule)
    if (rows.length === 0) {
      setError('No assignments found in that file. Check that it is your Canvas calendar feed, and that it has assignments with due dates.')
      return
    }
    setError('')
    setNote('')
    setLimited(null)
    setReview({ rows, url, session, rule, mapping: initialMapping(rows, state.courses), newNames: initialNewNames(rows) })
  }

  const open = (text: string, url?: string) => openCandidates(canvasCandidates(parseIcs(text), state, now), url)

  // The main page banner's "Review" lands here: open the review with what the last check found.
  useEffect(() => {
    if (!reviewRequested) return
    useSync.getState().clearReviewRequest()
    if (pending?.feedId === CANVAS_SESSION_ID) openCandidates(pending.candidates, undefined, true)
    else if (pending && feed?.url) openCandidates(pending.candidates, feed.url)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewRequested])

  const recheck = async () => {
    if (!feed?.url) return
    setError('')
    setNote('')
    setLimited(null)
    setChecking(true)
    try {
      const r = await checkCanvasFeed(feed, { setBanner: false })
      if (r.kind === 'review') openCandidates(r.candidates, feed.url)
      else if (r.kind === 'nothing') setNote('Nothing new in Canvas.')
      else if (r.kind === 'empty') {
        setError('No assignments found in that file. Check that it is your Canvas calendar feed, and that it has assignments with due dates.')
      }
    } catch (e) {
      if (e instanceof FeedLimitError) setLimited(e.scope)
      else setError(e instanceof Error ? e.message : "Couldn't reach the feed. Upload the file instead.")
    } finally {
      setChecking(false)
    }
  }

  const removeFeed = (saved: CalendarFeed) => {
    act.removeFeed({ id: saved.id })
    useSync.getState().setPending(null)
    toast.show('Saved link removed', { action: { label: 'Undo', onClick: () => act.addFeed(saved) } })
  }

  const confirm = () => {
    if (!review) return
    const rows = review.rows.map((r) => (r.title.trim() ? { ...r, title: r.title.trim() } : { ...r, title: '(untitled)' }))
    const { toCreate, courseMap, patches } = planCourses(rows, review.mapping, state.courses, newId, review.newNames)
    for (const c of toCreate) act.addCourse(c)
    const added = rows.filter((r) => r.include && !r.existingTaskId).length
    const updated = rows.filter((r) => r.include && r.existingTaskId).length
    act.confirmImport({ candidates: toCandidates(rows), courseMap, today: dateOf(now) })
    for (const p of patches) act.updateCourse({ id: p.id, patch: { importNames: p.importNames } })
    const existing = state.feeds.find((f) => f.kind === 'canvas')
    // Rows read from the Canvas login have no saved link to update or create.
    if (existing && !review.session) act.updateFeed({ id: existing.id, patch: { lastImported: now, ...(review.url ? { url: review.url } : {}) } })
    else if (!existing && review.url) act.addFeed({ id: newId(), kind: 'canvas', label: 'Canvas', url: review.url, lastImported: now })
    const parts = [added > 0 ? `Added ${added} ${added === 1 ? 'assignment' : 'assignments'}` : '', updated > 0 ? `updated ${updated} due ${updated === 1 ? 'date' : 'dates'}` : ''].filter(Boolean)
    const msg = parts.join(', ')
    toast.show(msg ? msg.charAt(0).toUpperCase() + msg.slice(1) : 'Import saved')
    setReview(null)
    useSync.getState().setPending(null)
    navigate('/tasks')
  }

  return (
    <Stack gap={3}>
      {review ? (
        <>
          <div>
            <h3 className="imp-h">Assignments from Canvas</h3>
            <Text variant="small" muted>
              Pick what to add before anything is saved.
            </Text>
          </div>
          <ImportReview
            rows={review.rows}
            onRows={(rows) => setReview({ ...review, rows })}
            courses={state.courses}
            savedRule={state.settings.earlyDueRule}
            onRememberRule={(r) => {
              act.updateSettings({ earlyDueRule: r })
              toast.show('Saved. New imports will use this rule.')
            }}
            mapping={review.mapping}
            onMapping={(mapping) => setReview({ ...review, mapping })}
            newNames={review.newNames}
            onNewNames={(newNames) => setReview({ ...review, newNames })}
            rule={review.rule}
            onRule={(rule) => setReview({ ...review, rule })}
            onConfirm={confirm}
            onCancel={() => setReview(null)}
          />
        </>
      ) : (
        <>
          {top ? top({ openSessionCandidates: (c) => openCandidates(c, undefined, true) }) : null}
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
