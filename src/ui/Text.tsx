// Text: typographic variants so screens never set font sizes themselves.
//   <Text>body</Text>  <Text variant="lead">  <Text variant="small" muted>  <Text variant="title" as="h2">
//   <Text strong numeric>  numeric = tabular figures for times and minutes.
import type { ElementType, HTMLAttributes } from 'react'
import { cx } from './cx'

export interface TextProps extends HTMLAttributes<HTMLElement> {
  variant?: 'body' | 'lead' | 'small' | 'title'
  muted?: boolean
  strong?: boolean
  numeric?: boolean
  as?: ElementType
}

export function Text({ variant = 'body', muted, strong, numeric, as: Tag = 'p', className, ...rest }: TextProps) {
  return (
    <Tag
      className={cx('u-text', `u-text--${variant}`, muted && 'u-text--muted', strong && 'u-text--strong', numeric && 'u-text--numeric', className)}
      {...rest}
    />
  )
}
