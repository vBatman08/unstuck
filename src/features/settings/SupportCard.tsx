// "Support this" card. Four states: no server, signed out, signed in (not a supporter), supporter.
// Supporter status comes only from the server. Never a pop-up, never nagging.
import { useEffect, useRef, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { dateOf, nowLocal } from '../../engine/time'
import { GOOGLE_CLIENT_ID, SUPPORT_URL } from '../../config'
import { accountsAvailable, isSupporter, useAccount } from '../../lib/account'
import { renderGoogleButton } from '../../lib/google'
import { IS_EXTENSION } from '../../ext/env'
import { askSiteLazy } from '../../ext/bridge/lazy'
import { Badge, Button, Stack, Text, TextInput, useToast } from '../../ui'
import { fmtLongDate } from './setupSummaries'

interface CompareRow {
  what: string
  free: string
  supporter: string
}

const COMPARE: CompareRow[] = [
  { what: 'Planning, templates, reminders, backup, file import', free: 'Yes', supporter: 'Yes' },
  { what: 'Canvas from a saved link', free: 'Press "Check Canvas now", 3 a day', supporter: 'Checked for you when the app opens and every hour while it is open, up to 100 a day' },
  { what: 'Themes', free: 'Match my device, Light, Dark', supporter: 'Also Dusk, Forest, Paper and High contrast, plus the check-off sound' },
]

// In the extension Canvas is read straight from the school's Canvas, so the row says that instead.
const EXTENSION_CANVAS_ROW: CompareRow = {
  what: 'Canvas',
  free: 'Press "Sync Canvas now", as often as you like',
  supporter: 'Synced for you when a new tab opens and every hour while Unstuck is open',
}

function compareRows(): CompareRow[] {
  return IS_EXTENSION ? COMPARE.map((r) => (r.what === 'Canvas from a saved link' ? EXTENSION_CANVAS_ROW : r)) : COMPARE
}

function Compare() {
  return (
    <table className="set-compare">
      <thead>
        <tr>
          <th scope="col"><span className="u-sr-only">What</span></th>
          <th scope="col">Free, no account</th>
          <th scope="col">Supporter</th>
        </tr>
      </thead>
      <tbody>
        {compareRows().map((r) => (
          <tr key={r.what}>
            <th scope="row">{r.what}</th>
            <td data-label="Free">{r.free}</td>
            <td data-label="Supporter">{r.supporter}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function DonateLink({ label }: { label: string }) {
  return SUPPORT_URL ? (
    <div>
      <a className="u-btn u-btn--secondary" href={SUPPORT_URL} target="_blank" rel="noopener">
        {label}
        <ExternalLink aria-hidden="true" />
        <span className="u-sr-only"> (opens in a new tab)</span>
      </a>
    </div>
  ) : (
    <Text variant="small" muted>The donation page is not open yet.</Text>
  )
}

/** Local development only: signs in by email against the Vite dev server. Not in production builds. */
function DevSignIn() {
  const busy = useAccount((s) => s.busy)
  const [devEmail, setDevEmail] = useState('')
  return (
    <form
      className="set-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (devEmail.trim()) void useAccount.getState().devSignIn(devEmail.trim())
      }}
    >
      <TextInput label="Dev sign-in (local server only)" type="email" value={devEmail} onChange={setDevEmail} />
      <div>
        <Button type="submit" variant="secondary" disabled={busy || !devEmail.trim()}>Dev sign-in</Button>
      </div>
    </form>
  )
}

/** Extension only: Google's button can't run here, so sign-in happens on the website and is handed over. */
function ExtensionSignIn() {
  const toast = useToast()
  return (
    <Stack gap={3}>
      {GOOGLE_CLIENT_ID === '' && !import.meta.env.DEV ? (
        <Text variant="small" muted>Sign-in is not open yet.</Text>
      ) : (
        <>
          <div>
            <Button
              variant="secondary"
              icon={<ExternalLink aria-hidden="true" />}
              onClick={() => {
                void askSiteLazy('account').then((ok) => {
                  if (!ok) toast.show("Couldn't open the website from here.")
                })
              }}
            >
              Sign in on the Unstuck website
            </Button>
          </div>
          <Text variant="small">
            The website opens in a new tab. Sign in there with Google and this extension picks it up. Then you can close that tab.
          </Text>
        </>
      )}
      {import.meta.env.DEV && GOOGLE_CLIENT_ID === '' ? <DevSignIn /> : null}
      <Text variant="small" muted>
        Signing in is only for supporters. If you sign in, we keep your Google account id and email so we can match a donation to you. Nothing else from Google, and none of your plan.
      </Text>
    </Stack>
  )
}

function SignIn() {
  const [wantGoogle, setWantGoogle] = useState(false)
  const [googleError, setGoogleError] = useState<string | null>(null)
  const [googleReady, setGoogleReady] = useState(false)
  const slot = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!wantGoogle || !slot.current) return
    let live = true
    renderGoogleButton(slot.current, GOOGLE_CLIENT_ID, (credential) => void useAccount.getState().signIn(credential)).then(
      () => {
        if (live) setGoogleReady(true)
      },
      (e: unknown) => {
        if (live) setGoogleError(e instanceof Error ? e.message : "Couldn't load Google's sign-in.")
      },
    )
    return () => {
      live = false
    }
  }, [wantGoogle])

  return (
    <Stack gap={3}>
      {import.meta.env.DEV && GOOGLE_CLIENT_ID === '' ? (
        <DevSignIn />
      ) : GOOGLE_CLIENT_ID === '' ? (
        <Text variant="small" muted>Sign-in is not open yet.</Text>
      ) : wantGoogle ? (
        <>
          <div ref={slot} className="set-google" />
          {googleError ? (
            <Text variant="small" role="alert">{googleError}</Text>
          ) : googleReady ? null : (
            <Text variant="small" muted>Loading Google's sign-in.</Text>
          )}
        </>
      ) : (
        <div>
          <Button variant="secondary" onClick={() => setWantGoogle(true)}>Sign in with Google</Button>
        </div>
      )}
      <Text variant="small" muted>
        Signing in is only for supporters. If you sign in, we keep your Google account id and email so we can match a donation to you. Nothing else from Google, and none of your plan.
      </Text>
    </Stack>
  )
}

function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="set-code">
      <code>{code}</code>
      <Button
        variant="secondary"
        size="tiny"
        onClick={() => {
          navigator.clipboard?.writeText(code).then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }}
      >
        {copied ? 'Copied' : 'Copy'}
      </Button>
    </div>
  )
}

function AccountActions() {
  const busy = useAccount((s) => s.busy)
  const [confirming, setConfirming] = useState(false)
  return (
    <Stack gap={3}>
      <div className="set-actions">
        <Button variant="secondary" onClick={() => useAccount.getState().signOut()}>Sign out</Button>
        {!confirming ? <Button variant="ghost" onClick={() => setConfirming(true)}>Delete account</Button> : null}
      </div>
      {confirming ? (
        <div className="set-confirm" role="group" aria-label="Delete account">
          <Text variant="small">
            This deletes your account, your supporter code and your donation records from our server, and signs you out. You stop being a supporter, and signing in again won't bring the donation back. Your plan stays on this device. This can't be undone.
          </Text>
          <div className="set-actions">
            <Button variant="danger" disabled={busy} onClick={() => void useAccount.getState().deleteAccount()}>Delete my account</Button>
            <Button variant="ghost" onClick={() => setConfirming(false)}>Keep it</Button>
          </div>
        </div>
      ) : null}
    </Stack>
  )
}

export function SupportCard() {
  const account = useAccount((s) => s.account)
  const busy = useAccount((s) => s.busy)
  const error = useAccount((s) => s.error)
  const [notFound, setNotFound] = useState(false)
  const supporter = isSupporter(account, dateOf(nowLocal()))
  const errorLine = error ? <Text variant="small" role="alert">{error}</Text> : null

  // (a) No server in this build: the plain explanation only.
  if (!accountsAvailable()) {
    return (
      <Stack gap={3}>
        <Text>Everything that plans your work is free, with no account and no ads. Supporter extras need the Unstuck server, which this version doesn't have, so a donation here is just a thank-you.</Text>
        <DonateLink label="Donate on Ko-fi" />
      </Stack>
    )
  }

  // (d) Supporter.
  if (account && supporter && account.supporterUntil) {
    return (
      <Stack gap={3}>
        <div>
          <Badge>Supporter</Badge>
        </div>
        <Text>{account.owner ? 'Owner account. Every supporter feature is on.' : `Supporter until ${fmtLongDate(account.supporterUntil)}. Thank you.`}</Text>
        <Text variant="small" muted>
          {IS_EXTENSION
            ? `You get Canvas synced for you when a new tab opens and every hour while Unstuck is open, the extra themes and the check-off sound. Signed in as ${account.email}.`
            : `You get automatic Canvas checks (when the app opens and every hour while it is open, up to 100 a day), the extra themes and the check-off sound. Signed in as ${account.email}.`}
        </Text>
        {errorLine}
        <AccountActions />
      </Stack>
    )
  }

  // (c) Signed in, not a supporter.
  if (account) {
    return (
      <Stack gap={3}>
        <Text>Signed in as {account.email}. No donation found for this account yet.</Text>
        <DonateLink label="Donate on Ko-fi" />
        <Text variant="small">Donate with this email on Ko-fi, or paste this code into the Ko-fi message:</Text>
        <CopyCode code={account.code} />
        <div className="set-actions">
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setNotFound(false)
              void useAccount.getState().refresh().then(() => {
                const s = useAccount.getState()
                if (!s.error && s.account && !isSupporter(s.account, dateOf(nowLocal()))) setNotFound(true)
              })
            }}
          >
            I've donated, check again
          </Button>
        </div>
        {notFound && !error ? <Text variant="small" role="status">No donation found for this account yet. Ko-fi can take a minute.</Text> : null}
        {errorLine}
        <Text variant="small" muted>A donation of any amount makes you a supporter for 365 days.</Text>
        <AccountActions />
      </Stack>
    )
  }

  // (b) Signed out.
  return (
    <Stack gap={3}>
      <Text>Everything that plans your work is free, with no account. If you donate, an account is how we know it was you, so supporters get automatic Canvas checks, extra themes and the check-off sound.</Text>
      <Compare />
      {errorLine}
      {IS_EXTENSION ? <ExtensionSignIn /> : <SignIn />}
    </Stack>
  )
}
