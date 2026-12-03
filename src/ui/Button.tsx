// Button: the one button style.
//   <Button onClick={...}>Start</Button>                       primary: filled accent, small
//   <Button variant="secondary" icon={<Plus />}>Add task</Button>   the planner's small bordered button
//   <Button variant="ghost" | "danger" size="tiny" | "lg" fullWidth>
// Variants: primary (one per screen, the next step), secondary, ghost, danger.
// size: 'tiny' (inline controls, like the planner's .tiny) | 'md' (default) | 'lg'.
// On touch (under 600px or a coarse pointer) every size gets a 44x44px hit area; the look stays compact.
// Defaults to type="button" so it never submits a form by accident.
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cx } from './cx'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'tiny' | 'md' | 'lg'
  icon?: ReactNode
  fullWidth?: boolean
}

export function Button({ variant = 'primary', size = 'md', icon, fullWidth, className, children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={cx('u-btn', `u-btn--${variant}`, size === 'lg' && 'u-btn--lg', size === 'tiny' && 'u-btn--tiny', fullWidth && 'u-btn--full', className)} {...rest}>
      {icon}
      {children}
    </button>
  )
}
