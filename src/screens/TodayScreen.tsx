// Today: the one thing to do next, then the day's time, the to-do list and what is done.
import { useMemo, useState } from 'react'
import { Sun } from 'lucide-react'
import { uncheckedHomework } from '../engine/schedule'
import { dateOf, fmtDate, fmtMin } from '../engine/time'
import { CoachMessages } from '../features/coach/CoachMessages'
import { useAddTime } from '../features/coach/useFixAction'
import { AllocationList } from '../features/items/AllocationList'
import { buildPiece, flattenAllocations, isBehindClock, pieceFromChunk } from '../features/items/pieces'
import type { Piece } from '../features/items/pieces'
import { DayBlocks } from '../features/blocks/DayBlocks'
import { HomeNudges } from '../features/nudges/HomeNudges'
import { DeadlinePills } from '../features/today/DeadlinePills'
import { DoneToday } from '../features/today/DoneToday'
import { EarlierHomework } from '../features/today/EarlierHomework'
import { FocusView } from '../features/today/FocusView'
import { NextUpCard } from '../features/today/NextUpCard'
import { StatsRow } from '../features/today/StatsRow'
import { deadlineGroups, doneToday, pushedTone, slackTone, studyTotals } from '../features/today/logic'
import '../features/today/today.css'
import { navigate, useRouteQuery } from '../lib/router'
import { useNow, useSchedule, useStore } from '../store'
import { Button, Card, EmptyState, PageHeader, ProgressBar, SectionHeader, Stack, Text, useToast } from '../ui'

export default function TodayScreen() {
  const now = useNow()
  const today = dateOf(now)
  const state = useStore((s) => s.state)
  const act = useStore((s) => s.act)
  const schedule = useSchedule()
  const toast = useToast()
  const addTime = useAddTime()
  const query = useRouteQuery()
  const [localFocus, setLocalFocus] = useState<Piece | undefined>()

  const dayPlan = schedule.days.find((d) => d.date === today)
  const blocks = useMemo(() => dayPlan?.blocks ?? [], [dayPlan])
  const ended = dayPlan?.ended === true || state.endedDay === today

  const pieces = useMemo(
    () => flattenAllocations(blocks).flatMap((a, i) => buildPiece(state, a, today, i) ?? []),
    [blocks, state, today],
  )
  const next = pieces[0]

  const focusId = query.get('focus')
  const miniMin = Number(query.get('min')) > 0 ? Number(query.get('min')) : undefined
  const queryFocus = useMemo(
    () => (focusId ? pieceFromChunk(state, focusId, miniMin ?? 15, today) : undefined),
    [focusId, miniMin, state, today],
  )
  const focus = queryFocus ?? localFocus
  const closeFocus = () => {
    setLocalFocus(undefined)
    if (focusId) navigate('/today', { replace: true })
  }

  const passed = useMemo(() => new Set(Object.values(schedule.tasks).filter((t) => t.passed).map((t) => t.taskId)), [schedule])
  const totals = studyTotals(state, passed)
  const hasWork = schedule.lastDeadline !== undefined
  const groups = deadlineGroups(state, schedule)
  const done = doneToday(state, today)
  const earlier = uncheckedHomework(state, today)

  const loggedToday = state.workLog.reduce((n, w) => (w.date === today ? n + w.minutes : n), 0)
  const capacity = blocks.reduce((n, b) => n + b.usableMin, 0) + loggedToday
  const plannedMin = dayPlan?.plannedMin ?? 0

  const noTasks = state.tasks.length === 0 && state.courses.every((c) => c.dailyHomeworkMin === 0)

  const endToday = () => {
    act.endDay({ date: today })
    toast.show('Today is closed. What was left moves to your next free time.', { action: { label: 'Undo', onClick: () => act.resumeDay() } })
  }

  return (
    <div className="today-stack">
      <PageHeader title="Today" subtitle={fmtDate(today)} />
      {noTasks ? (
        <EmptyState
          icon={<Sun width="100%" height="100%" />}
          title="No work yet"
          action={
            <Button size="lg" onClick={() => navigate('/tasks?add=1')}>
              Add work
            </Button>
          }
        >
          Add your first piece of work.
        </EmptyState>
      ) : ended ? (
            <Card tone="sunken" padding="roomy" as="section" aria-label="Today is closed">
              <div className="closed-card">
                <Text variant="title" as="h2">
                  Today is closed
                </Text>
                <Text muted>What was left moved to your next free time.</Text>
                <Button variant="secondary" onClick={() => act.resumeDay()}>
                  Resume today
                </Button>
              </div>
            </Card>
      ) : next ? (
            <NextUpCard piece={next} behind={isBehindClock(next, today, now)} onStart={setLocalFocus} />
      ) : null}
      <CoachMessages />
      <StatsRow
        loggedMin={totals.loggedMin}
        totalMin={totals.totalMin}
        slackMin={hasWork ? schedule.totalFreeMin : undefined}
        slackTone={slackTone(schedule.totalFreeMin, hasWork)}
        pushedMin={schedule.pushedLast3DaysMin}
        pushedTone={pushedTone(schedule.pushedLast3DaysMin)}
      />
      <DeadlinePills groups={groups} />

      {noTasks ? null : (
        <>
          <section>
            <SectionHeader title="Time for today" />
            {blocks.length === 0 && !ended ? (
              <Card tone="sunken" as="div">
                <Stack gap={3}>
                  <Text>No work time set for today.</Text>
                  <div className="add-time-row">
                    <Button onClick={() => addTime(today, 30)}>Add 30m</Button>
                    <Button variant="secondary" onClick={() => addTime(today, 60)}>
                      Add 1h
                    </Button>
                  </div>
                </Stack>
              </Card>
            ) : null}
            <DayBlocks date={today} />
            {capacity > 0 ? (
              <div className="capacity">
                <ProgressBar
                  value={loggedToday + plannedMin}
                  max={capacity}
                  label={`${fmtMin(capacity)} of work time, ${fmtMin(loggedToday)} done, ${fmtMin(plannedMin)} still planned`}
                />
              </div>
            ) : null}
          </section>

          {!ended && (pieces.length > 0 || blocks.length > 0) ? (
            <section>
              <SectionHeader title="To do" subtitle={pieces.length > 0 ? `${pieces.length} left, ${fmtMin(plannedMin)}` : undefined} />
              {pieces.length > 0 ? (
                <Stack gap={4}>
                  <AllocationList date={today} blocks={blocks} />
                  <div>
                    <Button variant="secondary" onClick={endToday}>
                      I'm done for today
                    </Button>
                  </div>
                </Stack>
              ) : blocks.length > 0 ? (
                <Card tone="sunken">
                  <Stack gap={3}>
                    <Text>Nothing left for today. Add time to work ahead.</Text>
                    <div>
                      <Button onClick={() => addTime(today, 30)}>Add 30m</Button>
                    </div>
                  </Stack>
                </Card>
              ) : null}
            </section>
          ) : null}

          <DoneToday items={done} today={today} />
          <EarlierHomework items={earlier} forceOpen={query.get('earlier') === '1'} />
        </>
      )}

      <HomeNudges />
      {focus ? <FocusView key={focus.key} piece={focus} miniMin={queryFocus ? (miniMin ?? 15) : undefined} onClose={closeFocus} /> : null}
    </div>
  )
}
