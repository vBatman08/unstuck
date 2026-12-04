// At most one small quiet card at the bottom of the Schedule view: install, then backup, then the single donation ask.
import { useEffect, useMemo, useState } from 'react'
import { SUPPORT_URL } from '../../config'
import { downloadBackup } from '../../lib/backup'
import { shouldShowSupportAsk } from '../../engine/messages'
import { dateOf } from '../../engine/time'
import type { ISODate } from '../../types'
import { IS_EXTENSION } from '../../ext/env'
import { useInstallPrompt } from '../../lib/install'
import { useNow, useSchedule, useStore } from '../../store'
import { Button, Card, Stack, Text } from '../../ui'
import { INSTALL_DISMISSED_KEY, LAST_BACKUP_KEY, OPEN_DAYS_KEY, addOpenDay, shouldOfferBackup, shouldOfferInstall } from './nudgeRules'
import './nudges.css'

function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // storage blocked: the nudge may repeat, nothing else breaks
  }
}

/** Record that a backup file was downloaded on this date. The settings screen may call this. */
export function noteBackupDownloaded(date: ISODate): void {
  write(LAST_BACKUP_KEY, date)
}

function readOpenDays(): string[] {
  try {
    const v: unknown = JSON.parse(read(OPEN_DAYS_KEY) ?? '[]')
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function HomeNudges() {
  const state = useStore((s) => s.state)
  const act = useStore((s) => s.act)
  const schedule = useSchedule()
  const now = useNow()
  const today = dateOf(now)
  const { canInstall, promptInstall, isStandalone, isIos } = useInstallPrompt()
  const [tick, setTick] = useState(0)

  const openDays = useMemo(() => {
    const next = addOpenDay(readOpenDays(), today)
    return next
  }, [today])
  useEffect(() => {
    write(OPEN_DAYS_KEY, JSON.stringify(openDays))
  }, [openDays])

  const todayPlan = schedule.days.find((d) => d.date === today)
  const unfinished = !!todayPlan && (todayPlan.plannedMin > 0 || todayPlan.homeworkOverflowMin > 0)
  const taskCount = state.tasks.length
  void tick

  // The extension is already installed: never offer "add to home screen" there.
  const canShowInstall = !IS_EXTENSION && (canInstall || isIos)
  const showInstall =
    canShowInstall &&
    shouldOfferInstall({ taskCount, openDays: openDays.length, standalone: isStandalone, dismissed: read(INSTALL_DISMISSED_KEY) === '1' })
  const showBackup =
    !unfinished &&
    shouldOfferBackup({ taskCount, standalone: isStandalone, lastBackup: read(LAST_BACKUP_KEY), today })
  const showSupport = !unfinished && SUPPORT_URL !== '' && shouldShowSupportAsk(state, schedule)

  const kind = showInstall ? 'install' : showBackup ? 'backup' : showSupport ? 'support' : null

  // Rendering the donation ask once is enough: it never comes back.
  useEffect(() => {
    if (kind === 'support') act.updateSettings({ supportAskShown: true })
  }, [kind, act])
  const [supportSeen, setSupportSeen] = useState(false)
  useEffect(() => {
    if (kind === 'support') setSupportSeen(true)
  }, [kind])

  if (kind === 'install') {
    return (
      <Card className="nudge" aria-label="Install Unstuck">
        <Stack gap={3}>
          <Text strong>Add Unstuck to your home screen</Text>
          {canInstall ? (
            <>
              <Text variant="small" muted>It keeps your plan saved and allows reminders.</Text>
              <div className="nudge-actions">
                <Button variant="secondary" onClick={() => void promptInstall().then(() => setTick((t) => t + 1))}>Install</Button>
                <Button variant="ghost" onClick={() => { write(INSTALL_DISMISSED_KEY, '1'); setTick((t) => t + 1) }}>Hide this</Button>
              </div>
            </>
          ) : (
            <>
              <ol className="nudge-steps">
                <li>Tap the Share button in Safari.</li>
                <li>Tap "Add to Home Screen".</li>
              </ol>
              <Text variant="small" muted>It keeps your plan saved and allows reminders.</Text>
              <div className="nudge-actions">
                <Button variant="ghost" onClick={() => { write(INSTALL_DISMISSED_KEY, '1'); setTick((t) => t + 1) }}>Hide this</Button>
              </div>
            </>
          )}
        </Stack>
      </Card>
    )
  }

  if (kind === 'backup') {
    return (
      <Card className="nudge" aria-label="Backup">
        <Stack gap={3}>
          <Text>Your plan lives only on this device. A backup file keeps a copy.</Text>
          <div className="nudge-actions">
            <Button
              variant="secondary"
              onClick={() => {
                downloadBackup(state, now)
                noteBackupDownloaded(today)
                setTick((t) => t + 1)
              }}
            >
              Download a backup
            </Button>
          </div>
        </Stack>
      </Card>
    )
  }

  if (kind === 'support' || supportSeen) {
    const done = state.tasks.reduce((s, t) => s + t.chunks.filter((c) => c.done).length, 0)
    return (
      <Card className="nudge" aria-label="Support Unstuck">
        <Stack gap={3}>
          <Text>
            You finished {done} {done === 1 ? 'part' : 'parts'} of your plan. Unstuck is free and funded by donations.
          </Text>
          <div className="nudge-actions">
            <Button
              variant="secondary"
              onClick={() => {
                window.open(SUPPORT_URL, '_blank', 'noopener,noreferrer')
                setSupportSeen(false)
              }}
            >
              Support this
            </Button>
            <Button variant="ghost" onClick={() => setSupportSeen(false)}>Not now</Button>
          </div>
        </Stack>
      </Card>
    )
  }

  return null
}
