// To-do rows for one day's planned allocations, in clock order.
//   <AllocationList date={date} blocks={dayPlan.blocks} compact? />
// Ticking a row logs the work with today's date, even for a future day (working ahead).
import { useMemo, useState } from 'react'
import { AlarmClock, Clock, MoreHorizontal, TriangleAlert } from 'lucide-react'
import type { ISODate, PlannedBlock } from '../../types'
import { dateOf, fmtClock, fmtDate, fmtDue, fmtMin } from '../../engine/time'
import { useNow, useSchedule, useStore } from '../../store'
import { Badge, Card, CheckCircle, IconButton, List, ListRow, Text } from '../../ui'
import { PieceMenu } from './PieceMenu'
import { buildPiece, flattenAllocations, isBehindClock, pieceName, plannedMinForTask } from './pieces'
import type { Piece } from './pieces'
import { usePieceActions } from './usePieceActions'
import './items.css'

export interface AllocationListProps {
  date: ISODate
  blocks: PlannedBlock[]
  compact?: boolean
}

export function AllocationList({ date, blocks, compact }: AllocationListProps) {
  const state = useStore((s) => s.state)
  const schedule = useSchedule()
  const now = useNow()
  const today = dateOf(now)
  const actions = usePieceActions()
  const [menu, setMenu] = useState<Piece | undefined>()

  const pieces = useMemo(
    () => flattenAllocations(blocks).flatMap((a, i) => buildPiece(state, a, date, i) ?? []),
    [blocks, state, date],
  )
  const todayBlocks = schedule.days.find((d) => d.date === today)?.blocks ?? []

  if (pieces.length === 0) {
    return (
      <Text muted>
        Nothing planned for this day.
      </Text>
    )
  }

  return (
    <>
      <Card padding="flush">
        <List label={`Planned for ${date === today ? 'today' : fmtDate(date)}`}>
          {pieces.map((p) => {
            const behind = isBehindClock(p, today, now)
            const name = pieceName(p)
            return (
              <ListRow
                key={p.key}
                accent={p.courseColor}
                leading={<CheckCircle checked={false} onChange={() => actions.checkOff(p)} label={`Mark ${name} done`} />}
                title={
                  <span className="alloc-title">
                    {p.courseName ? <Badge course={p.courseColor}>{p.courseName}</Badge> : null}
                    <span>{p.title}</span>
                  </span>
                }
                subtitle={
                  <span className="alloc-meta">
                    {p.kind === 'chunk' && p.chunkTitle && p.chunkTitle !== p.title ? <span>{p.chunkTitle}</span> : null}
                    <span className="alloc-line">
                      {p.start && p.end ? `${fmtClock(p.start)} to ${fmtClock(p.end)}, ` : ''}
                      {fmtMin(p.minutes)}
                    </span>
                    {compact ? null : (
                      <>
                        {p.due ? (
                          p.late ? (
                            <span className="alloc-flag alloc-flag--late">
                              <TriangleAlert aria-hidden="true" />
                              LATE, was due {fmtDue(p.due)}
                            </span>
                          ) : (
                            <span className="alloc-line">Finish by {fmtDue(p.due)}</span>
                          )
                        ) : null}
                        {p.partial && p.taskLeftMin > 0 ? <span className="alloc-line">{fmtMin(p.taskLeftMin)} left in task</span> : null}
                        {behind ? (
                          <span className="alloc-flag alloc-flag--behind">
                            <Clock aria-hidden="true" />
                            Behind the clock
                          </span>
                        ) : null}
                      </>
                    )}
                    {compact && (p.late || behind) ? (
                      <span className="alloc-flag alloc-flag--late">
                        {p.late ? <TriangleAlert aria-hidden="true" /> : <AlarmClock aria-hidden="true" />}
                        {p.late ? 'LATE' : 'Behind the clock'}
                      </span>
                    ) : null}
                  </span>
                }
                trailing={<IconButton aria-label={`More options for ${name}`} icon={<MoreHorizontal aria-hidden="true" />} onClick={() => setMenu(p)} />}
              />
            )
          })}
        </List>
      </Card>
      {menu ? (
        <PieceMenu
          key={menu.key}
          piece={menu}
          canPush={menu.date === today && menu.kind === 'chunk'}
          plannedTodayMin={menu.taskId ? plannedMinForTask(todayBlocks, menu.taskId) || menu.minutes : menu.minutes}
          onClose={() => setMenu(undefined)}
        />
      ) : null}
    </>
  )
}

export default AllocationList
