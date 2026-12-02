// Row: horizontal flex row, vertically centred by default.
//   <Row gap={3} justify="between" wrap>...</Row>
//   Give the child that should take the spare space className="u-grow".
import type { CSSProperties, ElementType, HTMLAttributes } from 'react'
import { cx } from './cx'

export interface RowProps extends HTMLAttributes<HTMLElement> {
  gap?: 1 | 2 | 3 | 4 | 5 | 6
  align?: 'start' | 'center' | 'end' | 'stretch'
  justify?: 'start' | 'center' | 'end' | 'between'
  wrap?: boolean
  as?: ElementType
}

const ALIGN = { start: 'flex-start', center: 'center', end: 'flex-end', stretch: 'stretch' }
const JUSTIFY = { start: 'flex-start', center: 'center', end: 'flex-end', between: 'space-between' }

export function Row({ gap = 3, align = 'center', justify = 'start', wrap, as: Tag = 'div', className, style, ...rest }: RowProps) {
  return (
    <Tag
      className={cx('u-row', wrap && 'u-row--wrap', className)}
      style={{ '--gap': `var(--space-${gap})`, '--align': ALIGN[align], '--justify': JUSTIFY[justify], ...style } as CSSProperties}
      {...rest}
    />
  )
}
