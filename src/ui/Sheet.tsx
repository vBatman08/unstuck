// Sheet: modal bottom sheet on phones, centred dialog on desktop.
//   <Sheet open={open} onClose={() => setOpen(false)} title="Add time" footer={<Button>Save</Button>}>...</Sheet>
// Traps focus, closes on Esc and backdrop click, locks page scroll, and returns focus to the
// element that opened it. Renders nothing when closed. `initialFocus` ref overrides first-field focus.
import { useEffect, useId, useRef } from 'react'
import type { ReactNode, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { IconButton } from './IconButton'

export interface SheetProps {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  footer?: ReactNode
  initialFocus?: RefObject<HTMLElement | null>
}

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

let scrollLocks = 0
function lockScroll(): () => void {
  scrollLocks += 1
  if (scrollLocks === 1) document.body.style.overflow = 'hidden'
  return () => {
    scrollLocks -= 1
    if (scrollLocks === 0) document.body.style.overflow = ''
  }
}

/** Shared signal for the toast layer: <html data-sheet-open> is set while one or more sheets are open. */
let openSheets = 0
export function trackOpenSheet(root: { setAttribute(n: string, v: string): void; removeAttribute(n: string): void }): () => void {
  openSheets += 1
  root.setAttribute('data-sheet-open', '')
  let released = false
  return () => {
    if (released) return
    released = true
    openSheets -= 1
    if (openSheets === 0) root.removeAttribute('data-sheet-open')
  }
}

export function Sheet({ open, onClose, title, children, footer, initialFocus }: SheetProps) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  })

  useEffect(() => {
    if (!open) return
    const opener = document.activeElement as HTMLElement | null
    const unlock = lockScroll()
    const untrack = trackOpenSheet(document.documentElement)
    const dialog = dialogRef.current
    const target =
      initialFocus?.current ??
      dialog?.querySelector('.u-sheet-body')?.querySelector<HTMLElement>(FOCUSABLE) ??
      dialog
    target?.focus()
    return () => {
      unlock()
      untrack()
      if (opener && document.contains(opener)) opener.focus()
    }
  }, [open, initialFocus])

  if (!open) return null

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onCloseRef.current()
      return
    }
    if (e.key !== 'Tab') return
    const nodes = dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE)
    if (!nodes || nodes.length === 0) {
      e.preventDefault()
      return
    }
    const first = nodes[0]
    const last = nodes[nodes.length - 1]
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === dialogRef.current)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && active === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return createPortal(
    <div
      className="u-sheet-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div ref={dialogRef} className="u-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} onKeyDown={onKeyDown}>
        <div className="u-sheet-head">
          <h2 id={titleId}>{title}</h2>
          <IconButton aria-label="Close" icon={<X aria-hidden="true" />} onClick={onClose} />
        </div>
        <div className="u-sheet-body">{children}</div>
        {footer ? <div className="u-sheet-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  )
}
