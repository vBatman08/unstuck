// Setup > Extras > "Mac app": plan sync for the owner account and the code that connects the Mac app.
// Owner only, never in the extension.
import { useState } from 'react'
import { useAccount } from '../../lib/account'
import { useNow } from '../../store'
import { showMacApp } from './macApp'
import { planSync } from '../../lib/plansync/planSync'
import { useSyncStatus } from '../../lib/plansync/usePlanSync'
import type { BeginResult } from '../../lib/plansync/core'
import { Button, ConfirmDialog, Stack, Text } from '../../ui'
import { macStateLine } from './setupSummaries'

interface Conflict {
  rev: number
  remote: Parameters<typeof planSync.resolve>[2]
}

function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="set-code">
      <code aria-label={`Code ${code.split('').join(' ')}`}>{code}</code>
      <Button
        variant="secondary"
        size="tiny"
        aria-label="Copy the code"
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

export function MacAppCard() {
  const owner = useAccount((s) => s.account?.owner === true)
  const status = useSyncStatus()
  const nowMs = new Date(useNow()).getTime()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const [code, setCode] = useState('')
  const [confirmOff, setConfirmOff] = useState(false)
  if (!showMacApp(owner)) return null

  const link = async () => {
    const c = await planSync.linkCode()
    if (!c.ok) {
      setError(c.message)
      return
    }
    setCode(c.code)
    window.location.href = `unstuck://link?code=${encodeURIComponent(c.code)}`
  }

  const after = async (r: BeginResult) => {
    if (r.kind === 'error') setError(r.message)
    else if (r.kind === 'conflict') setConflict({ rev: r.rev, remote: r.remote })
    else {
      setConflict(null)
      void planSync.sync()
      await link()
    }
  }

  const run = async (fn: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } finally {
      setBusy(false)
    }
  }

  const connect = () => run(async () => (status.on ? link() : after(await planSync.begin())))
  const choose = (choice: 'server' | 'mine') => {
    const c = conflict
    if (!c) return Promise.resolve()
    return run(async () => after(await planSync.resolve(choice, c.rev, c.remote)))
  }
  const turnOff = () =>
    run(async () => {
      const r = await planSync.disable(true)
      setConfirmOff(false)
      if (r.ok) setCode('')
      else setError(r.message)
    })

  return (
    <Stack gap={3}>
      <Text>Your plan is saved on your Unstuck server so your Mac app and this page stay the same.</Text>
      {status.on ? (
        <Text>{macStateLine(status.lastSyncedAt, nowMs)}</Text>
      ) : null}
      {status.note ? <Text variant="small" muted role="status">{status.note}</Text> : null}

      {conflict ? (
        <div className="set-confirm" role="group" aria-label="Which plan to keep">
          <Text>Your Unstuck server already has a saved plan, and it is different from the one in this browser.</Text>
          <Stack gap={2}>
            <Button disabled={busy} onClick={() => void choose('server')}>Use the synced plan here</Button>
            <Text variant="small" muted>Replaces the plan in this browser with the synced one. Anything only in this browser is lost.</Text>
          </Stack>
          <Stack gap={2}>
            <Button variant="secondary" disabled={busy} onClick={() => void choose('mine')}>Replace it with this browser's plan</Button>
            <Text variant="small" muted>Replaces the synced plan with this browser's. Anything only in the synced plan, or in your Mac app, is lost.</Text>
          </Stack>
          <div>
            <Button variant="ghost" disabled={busy} onClick={() => setConflict(null)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div className="set-actions">
          <Button disabled={busy} onClick={() => void connect()}>Connect my Mac</Button>
          {status.on ? (
            <Button variant="danger" disabled={busy} onClick={() => setConfirmOff(true)}>
              Turn off and delete the copy on the server
            </Button>
          ) : null}
        </div>
      )}

      {code ? (
        <Stack gap={2}>
          <CopyCode code={code} />
          <Text variant="small" muted>If nothing opened, type this code in the app. It works once, for 10 minutes.</Text>
        </Stack>
      ) : null}

      {error ? <Text variant="small" role="alert">{error}</Text> : null}

      <ConfirmDialog
        open={confirmOff}
        title="Turn off sync and delete the server copy?"
        confirmLabel="Turn off and delete"
        danger
        onCancel={() => setConfirmOff(false)}
        onConfirm={() => void turnOff()}
      >
        The copy of your plan on the Unstuck server is deleted. Your plan stays in this browser, and your Mac app keeps what it has, but it will no longer match this page.
      </ConfirmDialog>
    </Stack>
  )
}
