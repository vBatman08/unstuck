// Renders nothing. Keeps the reminder queue in step with the plan.
// Website: in-page timers while the page is open. Extension: the queue is written to
// chrome.storage.local and the background service worker shows the notifications (no page timers).
import { useEffect, useMemo, useRef } from 'react'
import { buildReminders } from '../../engine/messages'
import { notificationSupport, scheduleReminders } from '../../lib/notify'
import { useNow, useSchedule, useStore } from '../../store'
import { focusReminders, useFocusSession } from '../today/focusSession'
import { recapReminder } from '../recap/recap'
import { buildQueue, headsUp, stabilizeAt } from './queue'

export function ReminderScheduler(): null {
  const state = useStore((s) => s.state)
  const schedule = useSchedule()
  const now = useNow()
  // The hook hands back a fresh object every second; the key keeps the queue from being rebuilt for nothing.
  const { session } = useFocusSession()
  const sessionKey = JSON.stringify(session)
  const firstAt = useRef(new Map<string, string>())
  const queue = useMemo(() => {
    const recap = recapReminder(state, schedule, now)
    return buildQueue(
      headsUp(stabilizeAt(buildReminders(state, schedule, now), firstAt.current), now),
      [...(recap ? [recap] : []), ...focusReminders(session, Date.now())],
      now,
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, schedule, now, sessionKey])

  useEffect(() => {
    // Written out so the bundler drops the extension branch from the website.
    if (import.meta.env.VITE_TARGET === 'extension') {
      void import('./extQueue').then((m) => m.syncQueue(queue))
      return
    }
    if (notificationSupport() !== 'granted') return
    scheduleReminders(queue, now)
  }, [queue, now])
  return null
}
