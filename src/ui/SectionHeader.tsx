// SectionHeader: the planner's .sec label (11px uppercase muted) for a group, with an optional
// inline note and a right-side action.
//   <SectionHeader title="Later today" subtitle="2h 15m planned" action={<Button variant="ghost">Edit</Button>} />
// level sets the heading element (default h2).
import type { ReactNode } from 'react'

export interface SectionHeaderProps {
  title: string
  subtitle?: string
  action?: ReactNode
  level?: 2 | 3
}

export function SectionHeader({ title, subtitle, action, level = 2 }: SectionHeaderProps) {
  const H = level === 2 ? 'h2' : 'h3'
  return (
    <div className="u-section-head">
      <div>
        <H>{title}</H>
        {subtitle ? <div className="u-section-sub">{subtitle}</div> : null}
      </div>
      {action}
    </div>
  )
}
