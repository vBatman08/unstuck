// ItemRow: the planner's compact task row, shared by the schedule, Done today and Earlier homework.
//   <ItemRow lead={<CheckCircle ... />} tag={{ name: 'Bio', color: 2 }} title="Unit test: Ch 1" meta={[...]} trailing={<IconButton ... />} below={<menu />} />
// Line 1 = class tag + title. Line 2 = 12px muted meta items joined by a middle dot (empty items are skipped).
import type { ReactNode } from 'react'
import { Tag } from '../../ui'
import { cx } from '../../ui/cx'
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
}

export function ItemRow({ lead, tag, title, meta = [], trailing, below, done, late, behind }: ItemRowProps) {
  const items = meta.filter(Boolean)
  return (
    <li className={cx('it-row', done && 'it-row--done', late && 'it-row--late', behind && 'it-row--behind')}>
      <div className="it-row-line">
        {lead ? <span className="it-row-lead">{lead}</span> : null}
        <div className="it-row-body">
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
        {trailing ? <span className="it-row-trail">{trailing}</span> : null}
      </div>
      {below}
    </li>
  )
}
