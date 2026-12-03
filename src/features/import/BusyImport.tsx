// Section B: busy times from a calendar. Study blocks shrink around these events.
import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { busyEvents, parseIcs } from '../../engine/ics'
import { addDays, dateOf, fmtDue, newId } from '../../engine/time'
import { fetchFeed, relayAvailable } from '../../lib/fetchFeed'
import { useNow, useStore } from '../../store'
import type { BusyEvent, CalendarFeed } from '../../types'
import { Button, Stack, Text, TextInput, useToast } from '../../ui'
import { FeedSource } from './FeedSource'
import { FileButton } from './FileButton'

const DAYS = 120
const RELAY = relayAvailable()
const evWord = (n: number) => `${n} ${n === 1 ? 'event' : 'events'}`

export function BusyImport() {
  const now = useNow()
  const today = dateOf(now)
  const state = useStore((s) => s.state)
  const act = useStore((s) => s.act)
  const toast = useToast()
  const [found, setFound] = useState<{ events: BusyEvent[]; url?: string; label: string; text: string } | null>(null)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState('')
  const feeds = state.feeds.filter((f) => f.kind === 'busy')

  const eventsFrom = (text: string, id: string) => busyEvents(parseIcs(text), id, today, addDays(today, DAYS))

  const refresh = (feed: CalendarFeed, text: string) => {
    const events = eventsFrom(text, feed.id)
    act.setBusy({ calendarId: feed.id, events })
    act.updateFeed({ id: feed.id, patch: { lastImported: now } })
    toast.show(`Refreshed ${feed.label}: ${evWord(events.length)} in the next ${DAYS} days`)
  }

  const refreshLink = async (feed: CalendarFeed) => {
    if (!feed.url) return
    setError('')
    setBusyId(feed.id)
    try {
      refresh(feed, await fetchFeed(feed.url))
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't refresh that calendar.")
    } finally {
      setBusyId('')
    }
  }

  const save = () => {
    if (!found) return
    const id = newId()
    act.addFeed({ id, kind: 'busy', label: found.label.trim() || 'Calendar', ...(found.url ? { url: found.url } : {}), lastImported: now })
    const events = eventsFrom(found.text, id)
    act.setBusy({ calendarId: id, events })
    toast.show(`Saved. Study blocks now shrink around ${evWord(events.length)}.`)
    setFound(null)
  }

  const remove = (feed: CalendarFeed) => {
    const events = state.busy.filter((e) => e.calendarId === feed.id)
    act.removeFeed({ id: feed.id })
    toast.show(`Removed ${feed.label}`, {
      action: {
        label: 'Undo',
        onClick: () => {
          act.addFeed(feed)
          act.setBusy({ calendarId: feed.id, events })
        },
      },
    })
  }

  return (
    <Stack gap={3}>
      {found ? (
        <div className="imp-saved">
          <Text strong>
            Found {evWord(found.events.length)} in the next {DAYS} days
          </Text>
          {found.events.length === 0 ? (
            <Text variant="small" muted>
              Nothing will change. Check that you copied the right calendar.
            </Text>
          ) : null}
          <TextInput label="Name for this calendar" value={found.label} onChange={(label) => setFound({ ...found, label })} />
          <div className="imp-actions">
            <Button onClick={save}>Save this calendar</Button>
            <Button variant="ghost" onClick={() => setFound(null)}>
              Discard
            </Button>
          </div>
        </div>
      ) : (
        <FeedSource
          line={
            <>
              <strong>Busy times</strong>
              {RELAY ? ': paste a calendar link or upload a calendar file, and study blocks shrink around your events.' : ': upload a calendar file and study blocks shrink around your events.'}
            </>
          }
          linkLabel="Calendar link"
          fetchLabel="Find events"
          steps={
            RELAY ? (
              <Stack gap={2}>
                <Text variant="small">
                  Paste a calendar's private iCal link (in Google Calendar: Settings, your calendar, "Secret address in iCal format"; Apple and Outlook have the same) or upload an .ics file. Study blocks will shrink around those events.
                </Text>
              </Stack>
            ) : (
              <Stack gap={2}>
                <Text variant="small">
                  Open your Google, Apple or Outlook private iCal link in your browser. It downloads a file ending in .ics. If the link starts with webcal://, change that part to https:// first. Upload that file here. Study blocks will shrink around those events.
                </Text>
                <Text variant="small" muted>
                  In Google Calendar the link is under Settings, your calendar, "Secret address in iCal format".
                </Text>
              </Stack>
            )
          }
          onLoaded={(text, url) => {
            const events = eventsFrom(text, 'preview')
            setError('')
            setFound({ events, url, label: 'Calendar', text })
          }}
        />
      )}
      {error ? (
        <p className="imp-error" role="alert">
          {error}
        </p>
      ) : null}
      {feeds.length > 0 ? (
        <div>
          <Text strong>Saved calendars</Text>
          <ul className="imp-list" aria-label="Saved busy calendars">
            {feeds.map((f) => (
              <li key={f.id} className="imp-feed">
                <div className="imp-feed-text">
                  <Text strong>{f.label}</Text>
                  <Text variant="small" muted>
                    {`${evWord(state.busy.filter((e) => e.calendarId === f.id).length)}. ${f.lastImported ? `Last refreshed ${fmtDue(f.lastImported)}` : 'Never refreshed'}`}
                  </Text>
                </div>
                <div className="imp-actions">
                  {f.url && RELAY ? (
                    <Button variant="secondary" icon={<RefreshCw aria-hidden="true" />} disabled={busyId === f.id} onClick={() => void refreshLink(f)}>
                      {busyId === f.id ? 'Refreshing...' : 'Refresh'}
                    </Button>
                  ) : (
                    <>
                      {!RELAY && f.url ? (
                        <a className="u-btn u-btn--secondary" href={f.url.replace(/^webcal:/i, 'https:')} target="_blank" rel="noopener noreferrer">
                          Open the saved link
                        </a>
                      ) : null}
                      <FileButton label={RELAY || !f.url ? 'Refresh from file' : 'Upload a fresh .ics file'} accept=".ics,text/calendar,text/plain" onText={(t) => refresh(f, t)} onError={setError} />
                    </>
                  )}
                  <Button variant="ghost" onClick={() => remove(f)}>
                    Remove
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Stack>
  )
}
