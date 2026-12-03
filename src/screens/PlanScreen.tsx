// Plan: what each coming day holds, the usual week, and past days.
import { useMemo, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { dayHistory } from '../engine/schedule'
import { dateOf, fmtDate, fmtDue, fmtMin, fmtRelDay, weekdayOf } from '../engine/time'
import { AllocationList } from '../features/items/AllocationList'
import { DayBlocks } from '../features/blocks/DayBlocks'
import { WeeklyBlocksEditor } from '../features/blocks/WeeklyBlocksEditor'
import { useSharedSchedule } from '../features/blocks/useDayPlan'
import { capacityOf, deadlinesOn, isWeekend, nextDeadline, openTasks, pushedLabel } from '../features/plan/planLogic'
import { navigate, useRouteQuery } from '../lib/router'
import { useNow, useStore } from '../store'
import { Badge, Button, Card, ChipGroup, Countdown, EmptyState, PageHeader, ProgressBar, Stack, Text, useToast } from '../ui'
import type { DayPlan } from '../types'
import '../features/plan/plan.css'

type View = 'coming' | 'week' | 'history'
const VIEWS = [
  { value: 'coming' as const, label: 'Coming up' },
  { value: 'week' as const, label: 'Usual week' },
  { value: 'history' as const, label: 'History' },
]
const PAGE = 14

export default function PlanScreen() {
  const q = useRouteQuery().get('view')
  const view: View = q === 'week' ? 'week' : q === 'history' ? 'history' : 'coming'
  const state = useStore((s) => s.state)
  const schedule = useSharedSchedule()
  const next = nextDeadline(state, schedule)

  const setView = (v: View) => navigate(v === 'coming' ? '/plan' : `/plan?view=${v === 'week' ? 'week' : 'history'}`, { replace: true })

  return (
    <>
      <PageHeader title="Plan" />
      <div className="plan-summary">
        {schedule.lastDeadline ? <Text strong>{fmtMin(schedule.totalFreeMin)} of slack left</Text> : null}
        {next ? (
          <>
            <Text muted>Next deadline: {next.task.title}, {fmtDue(next.task.due)}</Text>
            <Countdown minutes={next.minutesToDue} />
          </>
        ) : (
          <Text muted>No deadlines coming up</Text>
        )}
      </div>
      <div className="plan-views">
        <ChipGroup label="View" hideLabel options={VIEWS} value={view} onChange={setView} />
      </div>
      {view === 'coming' ? <ComingUp /> : view === 'week' ? <UsualWeek /> : <History />}
    </>
  )
}

function ComingUp() {
  const state = useStore((s) => s.state)
  const act = useStore((s) => s.act)
  const schedule = useSharedSchedule()
  const now = useNow()
  const toast = useToast()
  const [shown, setShown] = useState(PAGE)
  const open = useMemo(() => openTasks(state, schedule), [state, schedule])
  const days = schedule.days.filter((d) => d.date > schedule.today)

  if (days.length === 0) {
    return (
      <EmptyState icon={<CalendarDays width="100%" height="100%" />} title="Nothing coming up" action={<Button onClick={() => navigate('/tasks')}>Add a task</Button>}>
        Add something with a deadline and the days before it fill in here.
      </EmptyState>
    )
  }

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
    <div className="plan-wide">
      <ul className="plan-days">
        {days.slice(0, shown).map((d) => {
          const cap = capacityOf(d)
          const full = cap > 0 && d.plannedMin >= cap
          const weekend = isWeekend(weekdayOf(d.date))
          const due = deadlinesOn(open, d.date)
          const hasAlloc = d.blocks.some((b) => b.allocations.length > 0)
          return (
            <li key={d.date}>
              <Card as="section" className={weekend ? 'plan-day plan-day--weekend' : 'plan-day'} aria-label={fmtDate(d.date)}>
                <div className="plan-day-head">
                  <h2>{fmtDate(d.date)}</h2>
                  <Text variant="small" muted>{weekend ? 'Weekend. ' : ''}{fmtRelDay(d.date, schedule.today) === 'tomorrow' ? 'Tomorrow' : ''}</Text>
                </div>
                <ProgressBar
                  label="Planned"
                  value={d.plannedMin}
                  max={cap}
                  valueText={`${fmtMin(d.plannedMin)} / ${fmtMin(cap)}${full ? ', Full' : ''}`}
                  tone={full ? 'warn' : 'accent'}
                />
                {due.length > 0 ? (
                  <div className="plan-deadlines">
                    {due.map((t) => {
                      const c = state.courses.find((x) => x.id === t.courseId)
                      return <Badge key={t.id} course={c?.color}>Due: {t.title}, {fmtDue(t.due).split(' ').slice(1).join(' ')}</Badge>
                    })}
                  </div>
                ) : null}
                <DayBlocks date={d.date} compact />
                {hasAlloc ? <AllocationList date={d.date} blocks={d.blocks} compact /> : <Text variant="small" muted>Nothing planned</Text>}
                {d.homeworkOverflowMin > 0 ? (
                  <Stack gap={2}>
                    <Text variant="small">{fmtMin(d.homeworkOverflowMin)} of homework doesn't fit</Text>
                    <div><Button variant="secondary" onClick={() => addHomeworkTime(d)}>Add 30m</Button></div>
                  </Stack>
                ) : null}
              </Card>
            </li>
          )
        })}
      </ul>
      {days.length > shown ? (
        <div className="plan-more">
          <Button variant="secondary" onClick={() => setShown(shown + PAGE)}>Show more days</Button>
        </div>
      ) : null}
    </div>
  )
}

function UsualWeek() {
  return (
    <Stack gap={4}>
      <Text>These times repeat every week. You can change any single day without affecting the others.</Text>
      <WeeklyBlocksEditor />
    </Stack>
  )
}

function History() {
  const state = useStore((s) => s.state)
  const now = useNow()
  const list = useMemo(() => dayHistory(state, dateOf(now)), [state, now])
  if (list.length === 0) {
    return <EmptyState title="No past days yet">Nothing yet. Each day shows up here once it's over.</EmptyState>
  }
  return (
    <ul className="plan-hist">
      {list.map((h) => (
        <li key={h.date}>
          <Card as="section" aria-label={fmtDate(h.date)}>
            <Stack gap={2}>
              <Text strong as="h2">{fmtDate(h.date)}</Text>
              <div className="plan-hist-stats">
                <Text variant="small">Planned {fmtMin(h.plannedMin)}</Text>
                <Text variant="small">Done {fmtMin(h.doneMin)}</Text>
                <Text variant="small" className={h.pushedMin >= 45 ? 'plan-hist-push--big' : undefined} strong={h.pushedMin >= 45}>
                  Pushed {fmtMin(h.pushedMin)}
                </Text>
              </div>
              {h.pushed.length > 0 ? (
                <ul className="plan-hist-items" aria-label="What got pushed">
                  {h.pushed.map((p, i) => (
                    <li key={i}><Text variant="small" as="span">{pushedLabel(state, p)}, {fmtMin(p.minutes)}</Text></li>
                  ))}
                </ul>
              ) : null}
            </Stack>
          </Card>
        </li>
      ))}
    </ul>
  )
}
