// Disclosure: accessible expand/collapse. A button with aria-expanded controls a content region.
//   <Disclosure summary="How do I get this file?" quiet>...steps...</Disclosure>
//   <Disclosure summary={<DaySummary />} open={open} onToggle={setOpen}>...</Disclosure>   controlled
//   <Disclosure summary="Classes" defaultOpen>...</Disclosure>                             uncontrolled
// quiet: the summary renders as a small text link instead of a full-width row.
// Content stays mounted while hidden (state inside is kept); `hidden` removes it from the tab order and accessibility tree.
import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { cx } from './cx'

export interface DisclosureProps {
  summary: ReactNode
  children: ReactNode
  defaultOpen?: boolean
  /** Controlled open state. When given, use onToggle to update it. */
  open?: boolean
  onToggle?: (open: boolean) => void
  quiet?: boolean
}

export function Disclosure({ summary, children, defaultOpen = false, open, onToggle, quiet }: DisclosureProps) {
  const [inner, setInner] = useState(defaultOpen)
  const isOpen = open ?? inner
  const id = useId()
  const toggle = () => {
    const next = !isOpen
    if (open === undefined) setInner(next)
    onToggle?.(next)
  }
  return (
    <div className={cx('u-disc', quiet && 'u-disc--quiet', isOpen && 'u-disc--open')}>
      <button type="button" className="u-disc-btn" aria-expanded={isOpen} aria-controls={id} onClick={toggle}>
        <span className="u-disc-summary">{summary}</span>
        <ChevronDown className="u-disc-chev" aria-hidden="true" />
      </button>
      <div id={id} className="u-disc-body" role="region" hidden={!isOpen}>
        {children}
      </div>
    </div>
  )
}
