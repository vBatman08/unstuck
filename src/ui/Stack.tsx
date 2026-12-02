// Stack: vertical flow with consistent gaps. Use instead of writing flex/margins.
//   <Stack gap={5}>...</Stack>      gap is a spacing step 1-7 (see --space-N in tokens.css), default 4
//   <Stack as="ul">                 renders another element
import type { CSSProperties, ElementType, HTMLAttributes } from 'react'
import { cx } from './cx'

export interface StackProps extends HTMLAttributes<HTMLElement> {
  gap?: 1 | 2 | 3 | 4 | 5 | 6 | 7
  as?: ElementType
}

export function Stack({ gap = 4, as: Tag = 'div', className, style, ...rest }: StackProps) {
  return <Tag className={cx('u-stack', className)} style={{ '--gap': `var(--space-${gap})`, ...style } as CSSProperties} {...rest} />
}
