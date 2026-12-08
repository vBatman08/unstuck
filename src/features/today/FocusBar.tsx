// The slim bar for a running timer whose focus view is closed.
//   <FocusBar session={s} nowMs={ms} onOpen={...} onStop={...} />   onOpen undefined = piece is gone
import { Button } from '../../ui'
import { sessionLine } from './focusSession'
import type { FocusSession } from './focusSession'
import './today.css'

export interface FocusBarProps {
  session: FocusSession
  nowMs: number
  /** Undefined when the piece is no longer in the plan: the bar offers "Stop timer" instead. */
  onOpen?: () => void
  onStop: () => void
}

export function FocusBar({ session, nowMs, onOpen, onStop }: FocusBarProps) {
  return (
    <section className="focus-bar" aria-label="Focus timer">
      <p className="focus-bar-text">{sessionLine(session, nowMs)}</p>
      {onOpen ? (
        <Button variant="secondary" size="tiny" onClick={onOpen}>
          Open
        </Button>
      ) : (
        <Button variant="secondary" size="tiny" onClick={onStop}>
          Stop timer
        </Button>
      )}
    </section>
  )
}
