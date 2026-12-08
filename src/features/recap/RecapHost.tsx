// Opens the recap on ?recap=1 only. "I'm done for today" navigates there itself, so other open tabs never pop it open.
import { useMemo } from 'react'
import { dateOf } from '../../engine/time'
import { navigate, parseHash, useRouteQuery } from '../../lib/router'
import { useNow, useSchedule, useStore } from '../../store'
import { movedToday } from './moved'
import { RecapSheet } from './RecapSheet'
import { buildRecap } from './recap'

export function RecapHost() {
  const now = useNow()
  const today = dateOf(now)
  const state = useStore((s) => s.state)
  const schedule = useSchedule()
  const wantsQuery = useRouteQuery().get('recap') === '1'
  const open = wantsQuery
  const recap = useMemo(() => (open ? buildRecap(state, schedule, today, state.endedDay === today ? movedToday(today) : 0) : null), [open, state, schedule, today])

  const close = () => {
    if (wantsQuery) navigate(`/${parseHash(window.location.hash).route}`, { replace: true })
  }

  if (!recap) return null
  return <RecapSheet open recap={recap} onClose={close} />
}
