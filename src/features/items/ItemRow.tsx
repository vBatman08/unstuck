// ItemRow: the planner's compact task row, shared by the schedule, Done today and Earlier homework.
//   <ItemRow lead={<CheckCircle ... />} tag={{ name: 'Bio', color: 2 }} title="Unit test: Ch 1" meta={[...]} trailing={<IconButton ... />} below={<menu />} />
// Line 1 = class tag + title. Line 2 = 12px muted meta items joined by a middle dot (empty items are skipped).
import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { AlarmClock, ChevronDown, TriangleAlert } from 'lucide-react'
import { CheckCircle, Tag } from '../../ui'
import { cx } from '../../ui/cx'
import { groupRange } from './groupPieces'
import type { HomeworkGroup } from './groupPieces'
import { fmtClock, fmtMin } from '../../engine/time'
import './items.css'

export interface ItemRowProps {
  lead?: ReactNode
  tag?: { name: string; color: number }
  title: ReactNode
  /** Meta items; falsy ones are skipped. */
  meta?: ReactNode[]
  trailing?: ReactNode
  /** Content under the row, e.g. the inline menu. */
  below?: ReactNode
  done?: boolean
  late?: boolean
  behind?: boolean
  /** Makes the text part of the row one button that opens something under the row. */
  expand?: { open: boolean; controlsId: string; onToggle: () => void }
}

export function ItemRow({ lead, tag, title, meta = [], trailing, below, done, late, behind, expand }: ItemRowProps) {
  const items = meta.filter(Boolean)
  const bodyInner = (
    <div className="it-row-text">
      <div className="it-row-t">
        {tag ? <Tag color={tag.color}>{tag.name}</Tag> : null} <span className="it-row-title">{title}</span>
      </div>
      {items.length > 0 ? (
        <div className="it-row-meta">
          {items.map((m, i) => (
            <span className="it-row-m" key={i}>
              {m}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
  return (
    <li className={cx('it-row', done && 'it-row--done', late && 'it-row--late', behind && 'it-row--behind')}>
      <div className="it-row-line">
        {lead ? <span className="it-row-lead">{lead}</span> : null}
        {expand ? (
          <button
            type="button"
            className="it-row-body it-row-body--btn"
            aria-expanded={expand.open}
            aria-controls={expand.controlsId}
            onClick={expand.onToggle}
          >
            {bodyInner}
            <ChevronDown className="it-row-chev" aria-hidden="true" />
          </button>
        ) : (
          <div className="it-row-body">{bodyInner}</div>
        )}
        {trailing ? <span className="it-row-trail">{trailing}</span> : null}
      </div>
      {below}
    </li>
  )
}

export interface HomeworkGroupRowProps {
  group: HomeworkGroup
  /** Any class in the group is behind the clock (today only). */
  behind?: boolean
  compact?: boolean
  onCheckAll: () => void
  /** The class rows, shown when the group is open. Pass <ItemRow>s. */
  children: ReactNode
  /** Open from the start of the next mount; default closed. */
  open?: boolean
  onToggle?: (open: boolean) => void
}

/** One "Homework" row for two or more classes; tap the text to open the class rows under it. */
export function HomeworkGroupRow({ group, behind, compact, onCheckAll, children, open, onToggle }: HomeworkGroupRowProps) {
  const [inner, setInner] = useState(false)
  const isOpen = open ?? inner
  const id = useId()
  const n = group.classes
  const late = group.pieces.some((p) => p.late)
  const range = compact ? undefined : groupRange(group.pieces)
  const toggle = () => {
    if (open === undefined) setInner(!isOpen)
    onToggle?.(!isOpen)
  }
  return (
    <ItemRow
      late={late}
      behind={behind}
      lead={<CheckCircle checked={false} onChange={onCheckAll} label={`Mark homework for ${n} classes done`} />}
      title="Homework"
      meta={[
        range ? <span className={behind ? 'it-row-time it-row-time--behind' : 'it-row-time'}>{`${fmtClock(range.start)}-${fmtClock(range.end)}`}</span> : null,
        `${n} classes`,
        fmtMin(group.minutes),
        late ? (
          <span className="it-row-flag it-row-flag--late">
            <TriangleAlert aria-hidden="true" />
            LATE
          </span>
        ) : null,
        behind ? (
          <span className="it-row-flag it-row-flag--behind">
            <AlarmClock aria-hidden="true" />
            Behind the clock
          </span>
        ) : null,
      ]}
      expand={{ open: isOpen, controlsId: id, onToggle: toggle }}
      below={
        <div id={id} hidden={!isOpen} className={isOpen ? 'it-group-open' : undefined}>
          {isOpen ? <ul className={compact ? 'it-rows it-rows--compact it-rows--nested' : 'it-rows it-rows--nested'}>{children}</ul> : null}
        </div>
      }
    />
  )
}
