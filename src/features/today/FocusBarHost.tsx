// The focus bar with its own clock, so the page around it does not re-render every second.
//   <FocusBarHost hidden={focusOpen} onOpen={(piece, miniMin) => ...} />
import { useMemo } from 'react'
import { dateOf } from '../../engine/time'
import { useNow, useSchedule, useStore } from '../../store'
import type { Piece } from '../items/pieces'
import { FocusBar } from './FocusBar'
import { clearFocusSession, useFocusSession } from './focusSession'
import { resolveSessionPiece } from './sessionTarget'

export function FocusBarHost({ hidden, onOpen }: { hidden?: boolean; onOpen: (piece: Piece, miniMin?: number) => void }) {
  const { session, nowMs } = useFocusSession()
  const state = useStore((s) => s.state)
  const schedule = useSchedule()
  const today = dateOf(useNow())
  const piece = useMemo(() => (session ? resolveSessionPiece(state, schedule, session, today) : undefined), [session, state, schedule, today])
  if (!session || hidden) return null
  return (
    <FocusBar
      session={session}
      nowMs={nowMs}
      onOpen={piece ? () => onOpen(piece, session.miniMin) : undefined}
      onStop={clearFocusSession}
    />
  )
}
