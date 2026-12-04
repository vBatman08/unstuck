// Compact rows for one day's planned allocations, in clock order (the planner's .item rows).
//   <AllocationList date={date} blocks={dayPlan.blocks} compact? />
// Ticking a row logs the work with today's date, even for a future day (working ahead).
// The ⋯ menu opens inline under the row on laptop and as a bottom sheet under 600px.
import { useMemo, useRef, useState } from 'react'
import { AlarmClock, MoreHorizontal, TriangleAlert } from 'lucide-react'
import type { ISODate, PlannedBlock } from '../../types'
import { dateOf, fmtDate } from '../../engine/time'
import { useNow, useSchedule, useStore } from '../../store'
import { CheckCircle, IconButton, Text, useIsNarrow } from '../../ui'
import { FocusView } from '../today/FocusView'
import { groupHomework } from './groupPieces'
import { HomeworkGroupRow, ItemRow } from './ItemRow'
import { PieceMenu } from './PieceMenu'
import { buildPiece, flattenAllocations, isBehindClock, pieceMeta, pieceName, pieceRowTitle, plannedMinForTask } from './pieces'
import type { Piece } from './pieces'
import { usePieceActions } from './usePieceActions'
import './items.css'

export interface AllocationListProps {
  date: ISODate
  blocks: PlannedBlock[]
  compact?: boolean
  /** Opens the focus timer from a parent that stays mounted; without it the list hosts its own. */
  onStart?: (p: Piece) => void
}

export function AllocationList({ date, blocks, compact, onStart }: AllocationListProps) {
  const state = useStore((s) => s.state)
  const schedule = useSchedule()
  const now = useNow()
  const today = dateOf(now)
  const actions = usePieceActions()
  const narrow = useIsNarrow()
  const [menuKey, setMenuKey] = useState<string | undefined>()
  const [focus, setFocus] = useState<Piece | undefined>()
  const opener = useRef<HTMLElement | null>(null)

  const pieces = useMemo(
    () => flattenAllocations(blocks).flatMap((a, i) => buildPiece(state, a, date, i) ?? []),
    [blocks, state, date],
  )
  const todayBlocks = schedule.days.find((d) => d.date === today)?.blocks ?? []
  const entries = useMemo(() => groupHomework(pieces), [pieces])
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({})
  const menuPiece = pieces.find((p) => p.key === menuKey)

  const closeMenu = () => {
    setMenuKey(undefined)
    const el = opener.current
    if (el && el.isConnected) el.focus()
  }

  const menuFor = (p: Piece) => (
    <PieceMenu
      key={p.key}
      piece={p}
      canPush={p.date === today && p.kind === 'chunk'}
      plannedTodayMin={p.taskId ? plannedMinForTask(todayBlocks, p.taskId) || p.minutes : p.minutes}
      onStart={onStart ?? setFocus}
      onClose={closeMenu}
    />
  )

  const rowFor = (p: Piece) => {
    const behind = isBehindClock(p, today, now)
    const name = pieceName(p)
    const m = pieceMeta(p)
    const open = menuKey === p.key
    return (
      <ItemRow
        key={p.key}
        late={p.late}
        behind={behind}
        lead={<CheckCircle checked={false} onChange={() => actions.checkOff(p)} label={`Mark ${name} done`} />}
        tag={p.courseName ? { name: p.courseName, color: p.courseColor ?? 0 } : undefined}
        title={pieceRowTitle(p)}
        meta={[
          m.range ? <span className={behind ? 'it-row-time it-row-time--behind' : 'it-row-time'}>{m.range}</span> : null,
          m.length,
          m.finishBy,
          p.late ? (
            <span className="it-row-flag it-row-flag--late">
              <TriangleAlert aria-hidden="true" />
              LATE{m.wasDue ? ` · ${m.wasDue}` : ''}
            </span>
          ) : null,
          m.left,
          behind ? (
            <span className="it-row-flag it-row-flag--behind">
              <AlarmClock aria-hidden="true" />
              Behind the clock
            </span>
          ) : null,
        ]}
        trailing={
          <IconButton
            aria-label={`More options for ${name}`}
            aria-expanded={narrow ? undefined : open}
            aria-haspopup={narrow ? 'dialog' : undefined}
            icon={<MoreHorizontal aria-hidden="true" />}
            onClick={(e) => {
              opener.current = e.currentTarget
              setMenuKey(open ? undefined : p.key)
            }}
          />
        }
        below={open && !narrow ? menuFor(p) : undefined}
      />
    )
  }

  return (
    <>
      {pieces.length === 0 ? (
        <Text muted>Nothing planned for this day.</Text>
      ) : (
        <ul className={compact ? 'it-rows it-rows--compact' : 'it-rows'} aria-label={`Planned for ${date === today ? 'today' : fmtDate(date)}`}>
          {entries.map((e) => {
            if (e.type === 'piece') return rowFor(e.piece)
            const behind = e.pieces.some((p) => isBehindClock(p, today, now))
            return (
              <HomeworkGroupRow
                key={e.key}
                group={e}
                behind={behind}
                compact={compact}
                open={openGroups[e.key] === true}
                onToggle={(o) => setOpenGroups((g) => ({ ...g, [e.key]: o }))}
                onCheckAll={() => actions.checkOffAll(e.pieces)}
              >
                {e.pieces.map(rowFor)}
              </HomeworkGroupRow>
            )
          })}
        </ul>
      )}
      {menuPiece && narrow ? menuFor(menuPiece) : null}
      {!onStart && focus ? <FocusView key={focus.key} piece={focus} onClose={() => setFocus(undefined)} /> : null}
    </>
  )
}

export default AllocationList
