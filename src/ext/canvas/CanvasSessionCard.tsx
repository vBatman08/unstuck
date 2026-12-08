// "Canvas, signed in": connect the school's Canvas once, then "Sync Canvas now" reads upcoming assignments
// straight from Canvas with the browser's login. Extension only (lazy-loaded by ImportSection).
// The review itself is the Import section's own screen: this card hands it the candidates.
import { useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { normalizeCanvasAddress } from './address'
import { CanvasNetworkError, NotCanvasError, NotSignedInError, fetchSelf } from './api'
import { forgetCanvasSession, saveCanvasSession } from './session'
import { checkCanvasSession } from './sync'
import { extApi } from '../browser'
import { relativeTime } from '../../features/sync/schedule'
import { CANVAS_SESSION_ID, useSync } from '../../features/sync/syncStore'
import type { IcsEvent } from '../../engine/ics'
import type { ImportCandidate } from '../../types'
import { Button, Stack, Text, TextInput } from '../../ui'

const NOT_SIGNED_IN = "You're not signed in to Canvas in this browser. Open Canvas, sign in, then press Connect again."
const NOT_CANVAS = "That address didn't answer like Canvas. Check it and try again."
const NO_ANSWER = "Couldn't reach Canvas. Check your connection and try again."
const COOKIES = 'Some browser settings block this (third-party cookies off). You can still use a Canvas calendar link or file below.'

type Problem = { text: string; signIn?: boolean }

function problemFor(e: unknown, connecting: boolean): Problem {
  if (e instanceof NotSignedInError) return { text: connecting ? NOT_SIGNED_IN : "You're not signed in to Canvas in this browser any more. Open Canvas, sign in, then press Sync Canvas now again.", signIn: true }
  if (e instanceof CanvasNetworkError) return { text: connecting ? NOT_CANVAS : NO_ANSWER }
  if (e instanceof NotCanvasError) return { text: NOT_CANVAS }
  return { text: NOT_CANVAS }
}

export function CanvasSessionCard({ onCandidates }: { onCandidates: (candidates: ImportCandidate[], events?: IcsEvent[]) => boolean }) {
  const session = useSync((s) => s.session)
  const lastAt = useSync((s) => s.lastChecked[CANVAS_SESSION_ID])
  const checkingNow = useSync((s) => s.checking)
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [note, setNote] = useState('')

  const openCanvas = (origin: string) => extApi()?.openTab(origin + '/')

  const connect = async () => {
    const api = extApi()
    const parsed = normalizeCanvasAddress(address)
    setNote('')
    if (!api) return
    if (!parsed.ok) {
      setProblem({ text: parsed.error })
      return
    }
    // The permission request must start here, straight from the click.
    const granted = api.requestOrigin(parsed.origin)
    setBusy(true)
    setProblem(null)
    try {
      if (!(await granted)) {
        setProblem({ text: "Unstuck can't read Canvas without that permission. Nothing was changed." })
        return
      }
      try {
        const me = await fetchSelf(parsed.origin)
        saveCanvasSession(me.firstName ? { origin: parsed.origin, name: me.firstName } : { origin: parsed.origin })
        setAddress('')
      } catch (e) {
        if (!(e instanceof NotSignedInError)) await api.removeOrigin(parsed.origin).catch(() => undefined)
        setProblem(problemFor(e, true))
        setAddress(parsed.origin.replace(/^https?:\/\//, ''))
      }
    } finally {
      setBusy(false)
    }
  }

  const sync = async () => {
    setNote('')
    setProblem(null)
    setBusy(true)
    try {
      const r = await checkCanvasSession({ setBanner: false })
      // The same opening step for both: past assignments still get their line and button. Only when it shows nothing do we say so.
      if (r.kind === 'review' || r.kind === 'nothing') {
        if (!onCandidates(r.all, r.events)) setNote('Canvas has nothing new.')
      } else if (r.kind === 'empty') setNote('Canvas has nothing new.')
    } catch (e) {
      setProblem(problemFor(e, false))
    } finally {
      setBusy(false)
    }
  }

  const disconnect = async () => {
    setNote('')
    setProblem(null)
    await forgetCanvasSession()
  }

  const host = session ? session.origin.replace(/^https?:\/\//, '') : ''
  const showCookies = problem?.signIn === true

  return (
    <Stack gap={3}>
      <div>
        <h3 className="imp-h">Canvas, signed in</h3>
        <Text variant="small" muted>
          Reads your upcoming assignments straight from Canvas, using the Canvas login already in this browser.
        </Text>
      </div>
      {session ? (
        <div className="imp-checkline">
          <Text>
            <strong>Connected to {host}</strong>
            {session.name ? ` as ${session.name}` : ''}
            {' · last synced '}
            {since(lastAt)}
          </Text>
          <div className="imp-actions">
            <Button icon={<RefreshCw aria-hidden="true" />} disabled={busy || checkingNow} onClick={() => void sync()}>
              {busy ? 'Syncing...' : 'Sync Canvas now'}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => void disconnect()}>
              Disconnect Canvas
            </Button>
          </div>
        </div>
      ) : (
        <form
          className="imp-linkform"
          onSubmit={(e) => {
            e.preventDefault()
            void connect()
          }}
        >
          <TextInput label="Your school's Canvas address" hint="For example school.instructure.com" value={address} onChange={setAddress} autoComplete="off" spellCheck={false} />
          <Button type="submit" disabled={busy}>
            {busy ? 'Connecting...' : 'Connect Canvas'}
          </Button>
        </form>
      )}
      {note ? (
        <p className="imp-note" role="status">
          {note}
        </p>
      ) : null}
      {problem ? (
        <div className="imp-error" role="alert">
          <p className="imp-line">{problem.text}</p>
          {showCookies ? <p className="imp-line">{COOKIES}</p> : null}
          {problem.signIn ? (
            <div className="imp-actions">
              <Button variant="secondary" onClick={() => openCanvas(session?.origin ?? normalizeOrigin(address))}>
                Open Canvas
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </Stack>
  )
}

/** "3 hours ago", or "never" before the first sync. */
function since(at: number | undefined): string {
  return at === undefined ? 'never' : relativeTime(at, Date.now())
}

function normalizeOrigin(address: string): string {
  const r = normalizeCanvasAddress(address)
  return r.ok ? r.origin : ''
}
