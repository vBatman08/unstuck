// EmptyState: small, quiet "nothing here" block with an optional single next step. No illustration;
// an icon shows only when you pass one (small, muted).
//   <EmptyState icon={<ListChecks />} title="No tasks yet" action={<Button>Add a task</Button>}>
//     Add one thing you need to finish and Unstuck will find the time.
//   </EmptyState>
import type { ReactNode } from 'react'

export interface EmptyStateProps {
  title: string
  icon?: ReactNode
  children?: ReactNode
  action?: ReactNode
}

export function EmptyState({ title, icon, children, action }: EmptyStateProps) {
  return (
    <div className="u-empty">
      {icon ? (
        <span className="u-empty-icon" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <h2>{title}</h2>
      {children ? <p>{children}</p> : null}
      {action ? <div className="u-empty-action">{action}</div> : null}
    </div>
  )
}
