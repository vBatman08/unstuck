// ListRow + List: tappable (or static) rows with leading control, title, subtitle and trailing slot.
//   <Card padding="flush"><List>
//     <ListRow leading={<CheckCircle .../>} title="Outline essay" subtitle="45m" trailing={<Countdown minutes={600} />} accent={2} />
//   </List></Card>
// Pass onClick to make the whole row a button (don't also put a button in leading/trailing of a
// clickable row: nest-free layouts only; use a static row with a separate trailing IconButton instead).
// accent = course colour index 0-7 draws a coloured left edge. done strikes the title through.
import type { CSSProperties, ReactNode } from 'react'
import { cx } from './cx'

export interface ListRowProps {
  title: ReactNode
  subtitle?: ReactNode
  leading?: ReactNode
  trailing?: ReactNode
  onClick?: () => void
  href?: string
  accent?: number
  done?: boolean
  'aria-label'?: string
}

export function ListRow({ title, subtitle, leading, trailing, onClick, href, accent, done, ...rest }: ListRowProps) {
  const style = accent === undefined ? undefined : ({ '--row-accent': `var(--course-${((accent % 8) + 8) % 8})` } as CSSProperties)
  const cls = cx('u-row-item', accent !== undefined && 'u-row-item--accent', done && 'u-row-item--done')
  const inner = (
    <>
      {leading ? <span className="u-row-lead">{leading}</span> : null}
      <span className="u-row-main">
        <span className="u-row-title">{title}</span>
        {subtitle ? <span className="u-row-sub">{subtitle}</span> : null}
      </span>
      {trailing ? <span className="u-row-trail">{trailing}</span> : null}
    </>
  )
  return (
    <li>
      {onClick ? (
        <button type="button" className={cls} style={style} onClick={onClick} {...rest}>
          {inner}
        </button>
      ) : href ? (
        <a className={cls} style={style} href={href} {...rest}>
          {inner}
        </a>
      ) : (
        <div className={cls} style={style} {...rest}>
          {inner}
        </div>
      )}
    </li>
  )
}

export function List({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <ul className="u-list" aria-label={label}>
      {children}
    </ul>
  )
}
