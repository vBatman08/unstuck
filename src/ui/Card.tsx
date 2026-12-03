// Card: the planner's card (white, 1px line, 14px radius, 14px padding). Not clickable itself; put a ListRow or Button inside.
//   <Card>...</Card>   <Card tone="accent" padding="roomy">   <Card padding="flush"> + ListRow list
// tone: 'plain' | 'sunken' | 'accent'. padding: 'normal' | 'roomy' | 'flush'. as="section" etc.
import type { ElementType, HTMLAttributes } from 'react'
import { cx } from './cx'

export interface CardProps extends HTMLAttributes<HTMLElement> {
  tone?: 'plain' | 'sunken' | 'accent'
  padding?: 'normal' | 'roomy' | 'flush'
  as?: ElementType
}

export function Card({ tone = 'plain', padding = 'normal', as: Tag = 'div', className, ...rest }: CardProps) {
  return (
    <Tag
      className={cx('u-card', tone !== 'plain' && `u-card--${tone}`, padding !== 'normal' && `u-card--${padding}`, className)}
      {...rest}
    />
  )
}
