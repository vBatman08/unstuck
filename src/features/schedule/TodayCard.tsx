// The planner's Today card: heading, one muted line, block chips, a thin bar, the slim next-up line,
// "To do" rows, "Done today" and "Earlier homework". Props come from ScheduleView.
import { useMemo } from 'react'
import { AlarmClock } from 'lucide-react'
import { uncheckedHomework } from '../../engine/schedule'
import { dateOf, fmtDate, fmtMin } from '../../engine/time'
import { navigate } from '../../lib/router'
import { clearMovedToday, setMovedToday } from '../recap/moved'
import { useAddTime } from '../coach/useFixAction'
import { AllocationList } from '../items/AllocationList'
import { buildPiece, flattenAllocations, isBehindClock } from '../items/pieces'
import type { Piece } from '../items/pieces'
import { DayBlocks } from '../blocks/DayBlocks'
import { dueItemsOn, dueTitle } from '../tasks/noPrep'
import { DoneToday } from '../today/DoneToday'
import { EarlierHomework } from '../today/EarlierHomework'
import { doneToday } from '../today/logic'
import { useSharedSchedule } from '../blocks/useDayPlan'
import { useNow, useStore } from '../../store'
import { Button, ProgressBar, Tag, Text, useToast } from '../../ui'

export function TodayCard({ forceEarlier, onStart }: { forceEarlier: boolean; onStart: (p: Piece) => void }) {
  const now = useNow()
  const today = dateOf(now)
  const schedule = useSharedSchedule()
  const state = useStore((s) => s.state)
  const act = useStore((s) => s.act)
  const toast = useToast()
  const addTime = useAddTime()

  const dayPlan = schedule.days.find((d) => d.date === today)
  const blocks = useMemo(() => dayPlan?.blocks ?? [], [dayPlan])
  const ended = dayPlan?.ended === true || state.endedDay === today

  const pieces = useMemo(
    () => flattenAllocations(blocks).flatMap((a, i) => buildPiece(state, a, today, i) ?? []),
    [blocks, state, today],
  )
  const next = pieces[0]
  const noPrepDue = useMemo(() => dueItemsOn(state.tasks, schedule, today, now).filter((i) => i.noPrep), [state.tasks, schedule, today, now])
  const behindMin = pieces.reduce((n, p) => (isBehindClock(p, today, now) ? n + p.minutes : n), 0)

  const done = doneToday(state, today)
  const earlier = uncheckedHomework(state, today)

  const loggedToday = state.workLog.reduce((n, w) => (w.date === today ? n + w.minutes : n), 0)
  const capacity = blocks.reduce((n, b) => n + b.usableMin, 0) + loggedToday
  const plannedMin = dayPlan?.plannedMin ?? 0

  const resume = () => {
    clearMovedToday()
    act.resumeDay()
  }

  const endToday = () => {
    setMovedToday(today, plannedMin)
    act.endDay({ date: today })
    navigate('/today?recap=1')
    toast.show('Today is closed. What was left moves to your next free time.', { action: { label: 'Undo', onClick: resume } })
  }

  return (
    <section className="sc-card sc-today" aria-label="Today">
      <div className="sc-todayhead">
        <div className="sc-todayhead-text">
          <h2>Today · {fmtDate(today)}</h2>
          <p className="sc-muted">
            {fmtMin(capacity)} of work time · {fmtMin(loggedToday)} done · {fmtMin(plannedMin)} still planned
          </p>
        </div>
        {ended ? (
          <Button variant="secondary" size="tiny" onClick={resume}>
            Resume today
          </Button>
        ) : pieces.length > 0 ? (
          <Button variant="secondary" size="tiny" onClick={endToday}>
            I'm done for today
          </Button>
        ) : null}
      </div>

      {noPrepDue.length > 0 ? (
        <p className="sc-muted">Due: {noPrepDue.map(dueTitle).join(', ')}</p>
      ) : null}

      {ended ? <p className="sc-muted sc-sched-closed">Today is closed. What was left moved to your next free time.</p> : null}

      {blocks.length === 0 && !ended ? (
        <div className="sc-sched-addtime">
          <Text variant="small" muted>No work time set for today.</Text>
          <Button size="tiny" variant="secondary" onClick={() => addTime(today, 30)}>Add 30m</Button>
          <Button size="tiny" variant="secondary" onClick={() => addTime(today, 60)}>Add 1h</Button>
        </div>
      ) : null}
      <DayBlocks date={today} />
      {capacity > 0 ? (
        <ProgressBar
          hideLabel
          tone={loggedToday + plannedMin >= capacity ? 'full' : 'accent'}
          value={loggedToday + plannedMin}
          max={capacity}
          label={`${fmtMin(capacity)} of work time, ${fmtMin(loggedToday)} done, ${fmtMin(plannedMin)} still planned`}
        />
      ) : null}

      {behindMin > 0 && !ended ? (
        <p className="sc-sched-note" role="note">
          <AlarmClock aria-hidden="true" />
          <span>
            <b>{fmtMin(behindMin)} behind the clock.</b> Those items were planned for earlier today. Keep going, or press "I'm done for today" and they move to your next free time.
          </span>
        </p>
      ) : null}

      {!ended && next ? (
        <div className="sc-nextline" role="group" aria-label="Next up">
          <span className="sc-nextline-lbl">Next</span>
          {next.courseName ? <Tag color={next.courseColor ?? 0}>{next.courseName}</Tag> : null}
          <span className="sc-nextline-t">{next.title}</span>
          <span className="sc-muted sc-nextline-min">{fmtMin(next.minutes)}</span>
          <Button size="tiny" onClick={() => onStart(next)} aria-label={`Start ${next.title}`}>
            Start
          </Button>
        </div>
      ) : null}

      {!ended && (pieces.length > 0 || blocks.length > 0) ? (
        <div className="sc-sched-sec">
          <h3 className="sc-sec-label">
            To do{pieces.length > 0 ? <span className="sc-sec-sub"> {pieces.length} left · {fmtMin(plannedMin)}</span> : null}
          </h3>
          {pieces.length > 0 ? (
            <AllocationList date={today} blocks={blocks} onStart={onStart} />
          ) : (
            <div className="sc-sched-addtime">
              <Text variant="small" muted>Nothing left for today. Add time to work ahead.</Text>
              <Button size="tiny" variant="secondary" onClick={() => addTime(today, 30)}>Add 30m</Button>
            </div>
          )}
        </div>
      ) : null}

      <DoneToday items={done} today={today} />
      <EarlierHomework items={earlier} forceOpen={forceEarlier} />
    </section>
  )
}
