import { useState } from 'react'
import { IS_EXTENSION } from '../../ext/env'
import { notificationSupport, requestReminderPermission } from '../../lib/notify'
import type { NotificationSupport } from '../../lib/notify'
import { useStore } from '../../store'
import { Button, Stack, Text, TimeInput, Toggle } from '../../ui'

function permissionNote(s: NotificationSupport): string {
  switch (s) {
    case 'granted':
      return 'Notifications are allowed for this app.'
    case 'needs-install':
      return 'On iPhone, reminders work after you add Unstuck to your Home Screen.'
    case 'denied':
      return "Notifications are blocked for this site. To allow them, open your browser's site settings, find Notifications for this site, and set it to Allow. Then come back here."
    case 'unsupported':
      return "This browser can't show notifications, so reminders will not appear."
    default:
      return 'Your browser needs your permission before reminders can appear.'
  }
}

/** In the extension, turning a reminder on asks for the notifications permission (never at load). */
export function RemindersCard() {
  const reminders = useStore((s) => s.state.settings.reminders)
  const act = useStore((s) => s.act)
  const recapTime = useStore((s) => s.state.settings.recapTime) ?? '20:30'
  const [support, setSupport] = useState<NotificationSupport>(() => notificationSupport())
  const askIfNeeded = (turnedOn: boolean) => {
    if (IS_EXTENSION && turnedOn && support === 'default') void requestReminderPermission().then(setSupport)
  }
  return (
    <Stack gap={3}>
        <Toggle label="When a study block starts" checked={reminders.blockStart} onChange={(blockStart) => { act.updateSettings({ reminders: { blockStart } }); askIfNeeded(blockStart) }} />
        <Toggle label="When I'm falling behind" checked={reminders.fallingBehind} onChange={(fallingBehind) => { act.updateSettings({ reminders: { fallingBehind } }); askIfNeeded(fallingBehind) }} />
        <Toggle label="End-of-day recap" checked={reminders.recap !== false} onChange={(recap) => { act.updateSettings({ reminders: { recap } }); askIfNeeded(recap) }} />
        {reminders.recap !== false ? (
          <TimeInput label="Recap time" value={recapTime} onChange={(v) => { if (/^\d{2}:\d{2}$/.test(v)) act.updateSettings({ recapTime: v }) }} />
        ) : null}
        <Text variant="small">{permissionNote(support)}</Text>
        {support === 'default' ? (
          <div>
            <Button variant="secondary" onClick={() => void requestReminderPermission().then(setSupport)}>
              Turn on notifications
            </Button>
          </div>
        ) : null}
        <Text variant="small" muted>
          For now reminders only arrive while the app is open or was open recently.
        </Text>
    </Stack>
  )
}
