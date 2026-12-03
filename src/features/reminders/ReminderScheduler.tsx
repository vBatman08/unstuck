// Renders nothing. Keeps the in-page reminder timers in step with the plan.
import { useEffect } from 'react'
import { buildReminders } from '../../engine/messages'
import { notificationSupport, scheduleReminders } from '../../lib/notify'
import { useNow, useSchedule, useStore } from '../../store'

export function ReminderScheduler(): null {
  const state = useStore((s) => s.state)
  const schedule = useSchedule()
  const now = useNow()
  useEffect(() => {
    if (notificationSupport() !== 'granted') return
    scheduleReminders(buildReminders(state, schedule, now), now)
  }, [state, schedule, now])
  return null
}
