// Section A: assignments from Canvas.
import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { canvasCandidates, parseIcs } from '../../engine/ics'
import { dateOf, fmtDue, newId } from '../../engine/time'
import { fetchFeed, relayAvailable } from '../../lib/fetchFeed'
import { navigate } from '../../lib/router'
import { useNow, useStore } from '../../store'
import type { EarlyDueRule } from '../../types'
import { Button, Card, SectionHeader, Stack, Text, useToast } from '../../ui'
import { FeedSource } from './FeedSource'
import { FileButton } from './FileButton'
import { ImportReview, initialMapping } from './ImportReview'
import { applyRule, planCourses, toCandidates, toRows } from './reviewState'
import type { ReviewRow } from './reviewState'

const RELAY = relayAvailable()
const PRIVACY_LINE =
  'The link is kept on this device. Fetching it passes through our relay, which does not store or log it. Uploading the file instead involves no server.'

interface Review {
  rows: ReviewRow[]
  url?: string
  mapping: Record<string, string>
  rule: EarlyDueRule
}

export function CanvasImport() {
  const now = useNow()
  const state = useStore((s) => s.state)
  const act = useStore((s) => s.act)
  const toast = useToast()
  const [review, setReview] = useState<Review | null>(null)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const feed = state.feeds.find((f) => f.kind === 'canvas')

  const open = (text: string, url?: string) => {
    const events = parseIcs(text)
    const rule = state.settings.earlyDueRule
    const rows = applyRule(toRows(canvasCandidates(events, state, now)), rule)
    if (rows.length === 0) {
      setError('No assignments found in that file. Check that it is your Canvas calendar feed, and that it has assignments with due dates.')
      return
    }
    setError('')
    setReview({ rows, url, rule, mapping: initialMapping(rows, state.courses) })
  }

  const recheck = async () => {
    if (!feed?.url) return
    setError('')
    setChecking(true)
    try {
      open(await fetchFeed(feed.url), feed.url)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't reach the feed. Upload the file instead.")
    } finally {
      setChecking(false)
    }
  }

  const confirm = () => {
    if (!review) return
    const rows = review.rows.map((r) => (r.title.trim() ? { ...r, title: r.title.trim() } : { ...r, title: '(untitled)' }))
    const { toCreate, courseMap } = planCourses(rows, review.mapping, state.courses, newId)
    for (const c of toCreate) act.addCourse(c)
    const added = rows.filter((r) => r.include && !r.existingTaskId).length
    const updated = rows.filter((r) => r.include && r.existingTaskId).length
    act.confirmImport({ candidates: toCandidates(rows), courseMap, today: dateOf(now) })
    const existing = state.feeds.find((f) => f.kind === 'canvas')
    if (existing) act.updateFeed({ id: existing.id, patch: { lastImported: now, ...(review.url ? { url: review.url } : {}) } })
    else if (review.url) act.addFeed({ id: newId(), kind: 'canvas', label: 'Canvas', url: review.url, lastImported: now })
    const parts = [added > 0 ? `Added ${added} ${added === 1 ? 'assignment' : 'assignments'}` : '', updated > 0 ? `updated ${updated} due ${updated === 1 ? 'date' : 'dates'}` : ''].filter(Boolean)
    const msg = parts.join(', ')
    toast.show(msg ? msg.charAt(0).toUpperCase() + msg.slice(1) : 'Import saved')
    setReview(null)
    navigate('/tasks')
  }

  return (
    <Stack gap={4}>
      <SectionHeader title="Assignments from Canvas" subtitle="Pick what to add before anything is saved." />
      {review ? (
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
          rule={review.rule}
          onRule={(rule) => setReview({ ...review, rule })}
          onConfirm={confirm}
          onCancel={() => setReview(null)}
        />
      ) : (
        <>
          {feed?.url ? (
            <Card tone="accent">
              <Stack gap={3}>
                <Text strong>Saved Canvas link</Text>
                <Text variant="small" muted>
                  {feed.lastImported ? `Last checked ${fmtDue(feed.lastImported)}.` : 'Not checked yet.'} The link stays on this device.
                </Text>
                <div className={RELAY ? undefined : 'imp-actions'}>
                  {RELAY ? (
                    <Button icon={<RefreshCw aria-hidden="true" />} disabled={checking} onClick={() => void recheck()}>
                      {checking ? 'Checking...' : 'Check for new assignments'}
                    </Button>
                  ) : (
                    <>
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
                    </>
                  )}
                </div>
                {RELAY ? null : (
                  <Text variant="small" muted>
                    Open the saved link. It downloads a new file ending in .ics. Upload that file here.
                  </Text>
                )}
                <div>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      const saved = feed
                      act.removeFeed({ id: saved.id })
                      toast.show('Saved link removed', { action: { label: 'Undo', onClick: () => act.addFeed(saved) } })
                    }}
                  >
                    Remove saved link
                  </Button>
                </div>
              </Stack>
            </Card>
          ) : null}
          {error ? (
            <p className="imp-error" role="alert">
              {error}
            </p>
          ) : null}
          <FeedSource
            linkLabel="Canvas calendar feed link"
            linkHint={PRIVACY_LINE}
            fetchLabel="Get assignments"
            fileSteps={
              <Stack gap={2}>
                <Text strong>Get your Canvas calendar file</Text>
                <Text variant="small">In Canvas, open Calendar, choose Calendar Feed, and copy the link. Open that link in your browser. It downloads a file ending in .ics. Upload that file here.</Text>
              </Stack>
            }
            help={
              <details className="imp-details">
                <summary>Where do I find this?</summary>
                <Text variant="small">In Canvas, open Calendar, choose Calendar Feed, and copy the link. Paste it here. If you would rather not use a link, download the .ics file the same way and upload it below.</Text>
              </details>
            }
            onLoaded={open}
          />
        </>
      )}
    </Stack>
  )
}
