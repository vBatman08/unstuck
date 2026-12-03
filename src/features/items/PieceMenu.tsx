// The ⋯ menu for one piece. One content component with today's actions; it renders inline under the
// row (the planner's .menu) on laptop and inside the bottom Sheet under 600px.
// Mount it with key={piece.key} so the minutes reset per piece.
//   <PieceMenu piece={piece} plannedTodayMin={45} canPush onStart={(p) => ...} onClose={() => ...} />
import { useId, useState } from 'react'
import { Button, Divider, MinutesStepper, Sheet, Stack, useIsNarrow } from '../../ui'
import { pieceName } from './pieces'
import type { Piece } from './pieces'
import { usePieceActions } from './usePieceActions'
import './items.css'

export interface PieceMenuProps {
  piece: Piece
  /** Minutes planned for the task today; recorded as pushed by "Not today". */
  plannedTodayMin: number
  /** Only today's pieces can be moved to tomorrow. */
  canPush: boolean
  /** Opens the focus timer for this piece. */
  onStart: (piece: Piece) => void
  onClose: () => void
}

export function PieceMenu(props: PieceMenuProps) {
  const narrow = useIsNarrow()
  if (narrow) {
    return (
      <Sheet open onClose={props.onClose} title={pieceName(props.piece)}>
        <PieceMenuContent {...props} sheet />
      </Sheet>
    )
  }
  return <PieceMenuContent {...props} />
}

function PieceMenuContent({ piece, plannedTodayMin, canPush, onStart, onClose, sheet }: PieceMenuProps & { sheet?: boolean }) {
  const actions = usePieceActions()
  const [minutes, setMinutes] = useState(piece.minutes)
  const inputId = useId()
  const run = (fn: () => void) => () => {
    fn()
    onClose()
  }
  const homework = piece.kind === 'homework'
  const size = sheet ? undefined : 'tiny'
  const full = sheet === true
  const gv = sheet ? 'ghost' : 'secondary'

  const spent = sheet ? (
    <MinutesStepper label="Minutes spent" value={minutes} onChange={setMinutes} step={5} min={0} max={600} />
  ) : (
    <div className="it-menu-spent">
      <label htmlFor={inputId}>Spent</label>
      <input
        id={inputId}
        className="u-input it-menu-input"
        type="number"
        inputMode="numeric"
        min={0}
        max={600}
        step={5}
        value={minutes}
        onChange={(e) => setMinutes(Math.min(600, Math.max(0, Math.round(Number(e.target.value)) || 0)))}
      />
      <span>min</span>
    </div>
  )

  const primary = (
    <>
      <Button size={size} fullWidth={full} variant={sheet ? 'primary' : 'secondary'} onClick={run(() => actions.logAndFinish(piece, minutes))}>
        Log and finish
      </Button>
      {homework ? (
        <Button size={size} fullWidth={full} variant="secondary" onClick={run(() => actions.nothingAssigned(piece))}>
          Nothing assigned
        </Button>
      ) : (
        <Button size={size} fullWidth={full} variant="secondary" disabled={minutes <= 0} onClick={run(() => actions.logMore(piece, minutes))}>
          Log it (more to do)
        </Button>
      )}
    </>
  )

  const more = homework ? null : (
    <>
      <Button size={size} fullWidth={full} variant={gv} onClick={run(() => actions.finishTask(piece))}>
        Whole task finished
      </Button>
      <Button size={size} fullWidth={full} variant={gv} onClick={run(() => actions.needMore(piece))}>
        Need more time (add 15m)
      </Button>
      {canPush ? (
        <Button size={size} fullWidth={full} variant={gv} onClick={run(() => actions.notToday(piece, plannedTodayMin))}>
          Not today, move to tomorrow
        </Button>
      ) : null}
      <Button size={size} fullWidth={full} variant={gv} onClick={run(() => actions.openTask(piece))}>
        Open task
      </Button>
    </>
  )

  const timer = (
    <Button size={size} fullWidth={full} variant={gv} onClick={run(() => onStart(piece))}>
      Start timer
    </Button>
  )

  if (sheet) {
    return (
      <Stack gap={4}>
        {spent}
        <Stack gap={2}>{primary}</Stack>
        <Divider />
        <Stack gap={1}>
          {timer}
          {more}
        </Stack>
      </Stack>
    )
  }

  return (
    <div
      className="it-menu"
      role="group"
      aria-label={`Options for ${pieceName(piece)}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
    >
      {spent}
      {primary}
      {timer}
      {more}
      <Button size="tiny" variant="ghost" onClick={onClose}>
        Close
      </Button>
    </div>
  )
}
