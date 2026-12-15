import { useRef, useState } from 'react'
import { Download, ExternalLink, Trash2, Upload } from 'lucide-react'
import { IS_EXTENSION } from '../../ext/env'
import { askSiteLazy, forgetExtensionDataLazy } from '../../ext/bridge/lazy'
import { forgetDeviceId } from '../../lib/fetchFeed'
import { useAccount } from '../../lib/account'
import { useSync } from '../sync/syncStore'
import { planSync } from '../../lib/plansync/planSync'
import { useSyncStatus } from '../../lib/plansync/usePlanSync'
import { downloadBackup, parseBackup } from '../../lib/backup'
import { useNow, useStore } from '../../store'
import type { AppState } from '../../types'
import { Button, Card, ConfirmDialog, Stack, Text, useToast } from '../../ui'
import { FileButton } from '../import/FileButton'
import { useInbox } from '../import/inbox'

export function DataCard() {
  const state = useStore((s) => s.state)
  const act = useStore((s) => s.act)
  const now = useNow()
  const toast = useToast()
  const [restore, setRestore] = useState<AppState | null>(null)
  const [error, setError] = useState('')
  const [erase, setErase] = useState(false)
  const [eraseError, setEraseError] = useState('')
  const erasing = useRef(false)
  const syncOn = useSyncStatus().on

  const backup = () => {
    downloadBackup(state, now)
    toast.show('Backup downloaded')
  }
  /** Erasing or replacing the plan also empties the waiting list; Undo brings it back with the plan. */
  const undoTo = (prev: AppState, msg: string) => {
    const waiting = useInbox.getState().items
    useInbox.getState().clear()
    toast.show(msg, {
      action: {
        label: 'Undo',
        onClick: () => {
          act.replaceAll(prev)
          useInbox.getState().add(waiting)
        },
      },
    })
  }

  return (
    <Card>
      <Stack gap={3}>
        <h2 className="set-h2">Your data</h2>
        <Text variant="small" muted>
          {IS_EXTENSION
            ? 'This plan is kept inside the extension. Removing the extension from Chrome deletes it, so download a backup first.'
            : 'Only in this browser. Clearing site data or not opening the app for a few weeks on iPhone can remove it, so keep a backup or install the app.'}
        </Text>
        <div className="set-actions">
          <Button variant="secondary" icon={<Download aria-hidden="true" />} onClick={backup}>
            Download a backup
          </Button>
          <FileButton
            label="Restore from a backup"
            accept=".json,application/json"
            icon={<Upload aria-hidden="true" />}
            onError={setError}
            onText={(text) => {
              const r = parseBackup(text)
              if (r.ok) {
                setError('')
                setRestore(r.state)
              } else setError(r.error)
            }}
          />
          <Button variant="danger" icon={<Trash2 aria-hidden="true" />} onClick={() => {
              setEraseError('')
              setErase(true)
            }}>
            Erase everything
          </Button>
        </div>
        {IS_EXTENSION ? (
          <Stack gap={2}>
            <div>
              <Button
                variant="secondary"
                icon={<ExternalLink aria-hidden="true" />}
                onClick={() => {
                  void askSiteLazy('plan').then((ok) => {
                    if (!ok) toast.show("Couldn't open the website from here.")
                  })
                }}
              >
                Copy my plan from the website
              </Button>
            </div>
            <Text variant="small" muted>
              Opens the website and copies the plan saved in this browser. You confirm before anything is replaced.
            </Text>
          </Stack>
        ) : null}
        {error ? (
          <p className="imp-error" role="alert">
            {error}
          </p>
        ) : null}
      </Stack>

      <ConfirmDialog
        open={restore !== null}
        title="Replace everything with this backup?"
        confirmLabel="Replace everything"
        danger
        onCancel={() => setRestore(null)}
        onConfirm={() => {
          if (restore) {
            const prev = state
            act.replaceAll(restore)
            undoTo(prev, 'Backup restored')
          }
          setRestore(null)
        }}
      >
        This replaces your classes, tasks, study times and settings with what is in the backup file. You can undo it for a few seconds afterwards, or download a backup of what you have now first.{syncOn ? ' Your synced copy on the Unstuck server follows, so your Mac app gets this plan too.' : ''}
        <div className="set-gap">
          <Button variant="secondary" icon={<Download aria-hidden="true" />} onClick={backup}>
            Download a backup first
          </Button>
        </div>
      </ConfirmDialog>

      <ConfirmDialog
        open={erase}
        title="Erase everything?"
        confirmLabel="Erase everything"
        danger
        onCancel={() => setErase(false)}
        onConfirm={async () => {
          if (erasing.current) return // a repeat click while this is still running
          erasing.current = true
          // The copy Undo will bring back is taken now, before anything is awaited.
          const prev = useStore.getState().state
          try {
          // With sync on, the copy on the server goes first (it is what the Mac app would otherwise bring back).
          // If that fails, nothing is erased.
          if (syncOn) {
            const r = await planSync.disable(true)
            if (!r.ok) {
              setEraseError(r.message)
              return
            }
          }
          act.resetAll()
          // Also forget what this device kept for calendar link checks and sign out here. A supporter account on the server stays.
          forgetDeviceId()
          useSync.getState().forget()
          useAccount.getState().signOut()
          // The extension also forgets its Canvas connection and any plan or sign-in left from the website.
          if (IS_EXTENSION) void forgetExtensionDataLazy()
          setErase(false)
          undoTo(prev, 'Everything erased')
          } finally {
            erasing.current = false
          }
        }}
      >
        This removes all your classes, tasks, study times, calendars and history from this browser. It also signs you out on this device and forgets the random id used for calendar link checks. It does not delete a supporter account. It cannot be recovered afterwards unless you have a backup.
        {syncOn ? ' Your synced copy on the Unstuck server is deleted too, and sync turns off.' : ''}
        {eraseError ? (
          <p className="imp-error" role="alert">
            {eraseError} Nothing was erased.
          </p>
        ) : null}
        <div className="set-gap">
          <Button variant="secondary" icon={<Download aria-hidden="true" />} onClick={backup}>
            Download a backup first
          </Button>
        </div>
      </ConfirmDialog>
    </Card>
  )
}
