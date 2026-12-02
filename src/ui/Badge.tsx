// Badge: tiny label. Optional course colour index (0-7) tints it; the text is always readable.
//   <Badge course={task.course.color}>Econ 101</Badge>   <Badge>Test</Badge>
import type { CSSProperties, ReactNode } from 'react'

export function Badge({ children, course }: { children: ReactNode; course?: number }) {
  const style = course === undefined ? undefined : ({ '--badge': `var(--course-${((course % 8) + 8) % 8})` } as CSSProperties)
  return (
    <span className="u-badge" style={style}>
      {children}
    </span>
  )
}
