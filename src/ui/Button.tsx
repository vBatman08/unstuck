// Button: the one button style.
//   <Button onClick={...}>Start</Button>                       primary, 44px high
//   <Button variant="secondary" icon={<Plus />}>Add task</Button>
//   <Button variant="ghost" | "danger" size="lg" fullWidth>
// Variants: primary (one per screen, the next step), secondary, ghost, danger. size: 'md' | 'lg'.
// Defaults to type="button" so it never submits a form by accident.
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cx } from './cx'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'md' | 'lg'
  icon?: ReactNode
  fullWidth?: boolean
}

export function Button({ variant = 'primary', size = 'md', icon, fullWidth, className, children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} className={cx('u-btn', `u-btn--${variant}`, size === 'lg' && 'u-btn--lg', fullWidth && 'u-btn--full', className)} {...rest}>
      {icon}
      {children}
    </button>
  )
}
