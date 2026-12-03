// Tag: the planner's solid class tag: coloured fill, bold 11px text, 5px radius.
//   <Tag color={course.color}>BIO</Tag>      color = course colour index 0-7 (wraps)
// The text colour is --on-course, which keeps >= 4.5:1 against every --course-N in every theme.
import type { CSSProperties, ReactNode } from 'react'

export function Tag({ color, children }: { color: number; children: ReactNode }) {
  const style = { '--tag': `var(--course-${((color % 8) + 8) % 8})` } as CSSProperties
  return (
    <span className="u-tag" style={style}>
      {children}
    </span>
  )
}
