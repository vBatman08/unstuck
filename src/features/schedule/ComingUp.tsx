// "Coming up": a responsive grid of the planner's day cards. Under 600px tomorrow is open and every
// later day is one tappable summary line that expands in place (kept while this view is mounted).
import { useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { fmtDate, fmtDue, fmtMin, fmtRelDay, weekdayOf } from '../../engine/time'
import { navigate } from '../../lib/router'
import { useNow, useStore } from '../../store'
import { Button, Chip, Disclosure, EmptyState, ProgressBar, Text, useIsNarrow, useToast } from '../../ui'
import type { DayPlan } from '../../types'
import type { Piece } from '../items/pieces'
import { useSharedSchedule } from '../blocks/useDayPlan'
import { DayBlocks } from '../blocks/DayBlocks'
import { AllocationList } from '../items/AllocationList'
import { daysToShow } from '../today/logic'
import { capacityOf, isWeekend } from '../plan/planLogic'
import { dueItemsOn, dueTitle } from '../tasks/noPrep'
import type { DueItem } from '../tasks/noPrep'

type Range = 3 | 7 | 30
const RANGES: { value: Range; label: string }[] = [
  { value: 3, label: '3 days' },
  { value: 7, label: 'Week' },
  { value: 30, label: 'Month' },
]

export function ComingUp({ onStart }: { onStart?: (p: Piece) => void }) {
  const state = useStore((s) => s.state)
  const act = useStore((s) => s.act)
  const schedule = useSharedSchedule()
  const now = useNow()
  const toast = useToast()
  const narrow = useIsNarrow()
  const [range, setRange] = useState<Range>(3)
  const [openDays, setOpenDays] = useState<Record<string, boolean>>({})
  const days = daysToShow(
    schedule.days.filter((d) => d.date > schedule.today),
    range,
  )

  const addHomeworkTime = (d: DayPlan) => {
    const prev = state.dayBlocks[d.date]
    const before = useStore.getState().state
    act.quickAddTime({ date: d.date, minutes: 30, now })
    if (useStore.getState().state === before) {
      toast.show(`${fmtDate(d.date)} already runs to 11:59pm. Add a block earlier in the day instead.`)
      return
    }
    toast.show(`Added 30m to ${fmtDate(d.date)}.`, {
      action: {
        label: 'Undo',
        onClick: () =>
          useStore.setState((s) => {
            const rest = { ...s.state.dayBlocks }
            if (prev === undefined) delete rest[d.date]
            else rest[d.date] = prev
            return { state: { ...s.state, dayBlocks: rest } }
          }),
      },
    })
  }

  return (
    <section className="sc-sched-coming" aria-labelledby="coming-up-h">
      <div className="sc-sched-headrow">
        <h2 id="coming-up-h" className="sc-sched-h2">Coming up</h2>
        <div className="sc-range" role="group" aria-label="How far ahead">
          {RANGES.map((r) => (
            <Chip key={r.value} selected={range === r.value} onClick={() => setRange(r.value)}>
              {r.label}
            </Chip>
          ))}
        </div>
      </div>
      {days.length === 0 ? (
        <EmptyState icon={<CalendarDays width="100%" height="100%" />} title="Nothing coming up" action={<Button onClick={() => navigate('/tasks')}>Add a task</Button>}>
          Add something with a deadline and the days before it fill in here.
        </EmptyState>
      ) : (
        <ul className="sc-grid">
            {days.map((d) => (
              <li key={d.date}>
                <DayCard
                  day={d}
                  today={schedule.today}
                  due={dueItemsOn(state.tasks, schedule, d.date, now)}
                  narrow={narrow}
                  expanded={openDays[d.date] ?? fmtRelDay(d.date, schedule.today) === 'tomorrow'}
                  onToggle={(v) => setOpenDays((m) => ({ ...m, [d.date]: v }))}
                  onAddHomework={() => addHomeworkTime(d)}
                  onStart={onStart}
                />
              </li>
            ))}
        </ul>
      )}
    </section>
  )
}

interface DayCardProps {
  day: DayPlan
  today: string
  due: DueItem[]
  narrow: boolean
  expanded: boolean
  onToggle: (open: boolean) => void
  onAddHomework: () => void
  onStart?: (p: Piece) => void
}

function DayCard({ day: d, today, due, narrow, expanded, onToggle, onAddHomework, onStart }: DayCardProps) {
  const cap = capacityOf(d)
  const full = cap > 0 && d.plannedMin >= cap
  const weekend = isWeekend(weekdayOf(d.date))
  const tomorrow = fmtRelDay(d.date, today) === 'tomorrow'
  const hasAlloc = d.blocks.some((b) => b.allocations.length > 0)
  const planned = `${fmtMin(d.plannedMin)} / ${fmtMin(cap)}`

  const head = (
    <span className="sc-day-head">
      <span className="sc-day-name">
        {fmtDate(d.date)}
        {tomorrow || weekend ? <span className="sc-muted sc-day-sub"> {[tomorrow ? 'Tomorrow' : '', weekend ? 'Weekend' : ''].filter(Boolean).join(' · ')}</span> : null}
      </span>
      <span className="sc-muted sc-day-planned">
        {planned}
        {full ? ', full' : ''}
      </span>
      {due.length > 0 ? (
        <span className="sc-day-badges">
          {due.map((i) => (
            <span key={i.task.id} className="sc-exb">Due: {dueTitle(i)}, {fmtDue(i.task.due).split(' ').slice(1).join(' ')}</span>
          ))}
        </span>
      ) : null}
    </span>
  )

  const body = (
    <div className="sc-day-body">
      <DayBlocks date={d.date} compact />
      <ProgressBar hideLabel label={`Planned on ${fmtDate(d.date)}`} value={d.plannedMin} max={cap} valueText={`${planned}${full ? ', Full' : ''}`} tone={full ? 'full' : 'accent'} />
      {hasAlloc ? <AllocationList date={d.date} blocks={d.blocks} compact onStart={onStart} /> : <Text variant="small" muted>Nothing planned</Text>}
      {d.homeworkOverflowMin > 0 ? (
        <div className="sc-sched-addtime">
          <Text variant="small">{fmtMin(d.homeworkOverflowMin)} of homework doesn't fit</Text>
          <Button size="tiny" variant="secondary" onClick={onAddHomework}>Add 30m</Button>
        </div>
      ) : null}
    </div>
  )

  return (
    <section className={weekend ? 'sc-card sc-day sc-day--weekend' : 'sc-card sc-day'} aria-label={fmtDate(d.date)}>
      {narrow ? (
        <Disclosure open={expanded} onToggle={onToggle} summary={head}>
          {body}
        </Disclosure>
      ) : (
        <>
          <div className="sc-day-top">{head}</div>
          {body}
        </>
      )}
    </section>
  )
}
