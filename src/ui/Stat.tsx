// Stat: the planner's small stat tile: value on top (16px bold), tiny uppercase label under it,
// and an optional one-word note so a problem is never shown by colour alone.
//   <Stat label="Slack left" value="3h 20m" />
//   <Stat label="Pushed, last 3 days" value="4" note="Rising" tone="warn" />
// tone: 'default' | 'warn' (amber value) | 'critical' (red value).
import type { ReactNode } from 'react'
import { cx } from './cx'

export interface StatProps {
  label: string
  value: ReactNode
  note?: string
  tone?: 'default' | 'warn' | 'critical'
}

export function Stat({ label, value, note, tone = 'default' }: StatProps) {
  return (
    <div className={cx('u-stat', tone !== 'default' && `u-stat--${tone}`)}>
      <div className="u-stat-value">
        <span className="u-stat-num">{value}</span>
        {note ? <span className="u-stat-note">{note}</span> : null}
      </div>
      <div className="u-stat-label">{label}</div>
    </div>
  )
}
