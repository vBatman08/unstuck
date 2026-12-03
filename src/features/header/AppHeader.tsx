// The page header: app name and date, the three numbers, the Setup button, then deadline pills.
import { useMemo } from 'react'
import { APP_NAME } from '../../config'
import { dateOf, fmtDate } from '../../engine/time'
import { navigate } from '../../lib/router'
import { useNow, useSchedule, useStore } from '../../store'
import { Button } from '../../ui'
import { deadlineGroups, pushedTone, slackTone, studyTotals } from '../today/logic'
import { DeadlinePills } from './DeadlinePills'
import { StatsRow } from './StatsRow'
import './header.css'

export function AppHeader() {
  const now = useNow()
  const today = dateOf(now)
  const state = useStore((s) => s.state)
  const schedule = useSchedule()
  const passed = useMemo(() => new Set(Object.values(schedule.tasks).filter((t) => t.passed).map((t) => t.taskId)), [schedule])
  const totals = studyTotals(state, passed)
  const hasWork = schedule.lastDeadline !== undefined
  const groups = deadlineGroups(state, schedule)
  return (
    <header className="hdr">
      <div className="hdr-top">
        <div className="hdr-title">
          <h1>{APP_NAME}</h1>
          <p className="hdr-date">{fmtDate(today)}</p>
        </div>
        <div className="hdr-right">
          <StatsRow
            loggedMin={totals.loggedMin}
            totalMin={totals.totalMin}
            slackMin={hasWork ? schedule.totalFreeMin : undefined}
            slackTone={slackTone(schedule.totalFreeMin, hasWork)}
            pushedMin={schedule.pushedLast3DaysMin}
            pushedTone={pushedTone(schedule.pushedLast3DaysMin)}
          />
          <Button className="hdr-setup" variant="secondary" onClick={() => navigate('/setup')}>
            Setup
          </Button>
        </div>
      </div>
      <DeadlinePills groups={groups} today={today} />
    </header>
  )
}
