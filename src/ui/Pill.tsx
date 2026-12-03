// Pill: the planner's .exam pill: a rounded badge (e.g. "5 days") followed by a label.
//   <Pill badge="5 days">Biology unit test · Dec 8</Pill>
//   <Pill badge="2 days" tone="soon">...</Pill>      amber: due within about 3 days
//   <Pill badge="Past" tone="past">...</Pill>         muted, struck-through label
// The badge is always text, so the tone is never the only signal.
import type { ReactNode } from 'react'
import { cx } from './cx'

export interface PillProps {
  badge: string
  tone?: 'default' | 'soon' | 'past'
  children: ReactNode
}

export function Pill({ badge, tone = 'default', children }: PillProps) {
  return (
    <span className={cx('u-xpill', tone !== 'default' && `u-xpill--${tone}`)}>
      <span className="u-xpill-badge">{badge}</span>
      <span className="u-xpill-label">{children}</span>
    </span>
  )
}
