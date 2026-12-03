// IconButton: compact round icon-only button (44px hit area on touch). aria-label is required (TypeScript enforces it).
//   <IconButton aria-label="Close" icon={<X />} onClick={...} />
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cx } from './cx'

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'children'> {
  'aria-label': string
  icon: ReactNode
  variant?: 'ghost' | 'secondary'
}

export function IconButton({ icon, variant = 'ghost', className, type = 'button', ...rest }: IconButtonProps) {
  return (
    <button type={type} className={cx('u-iconbtn', variant === 'secondary' && 'u-iconbtn--secondary', className)} {...rest}>
      {icon}
    </button>
  )
}
