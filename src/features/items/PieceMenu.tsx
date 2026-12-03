// The "more" menu for one piece. Mount it with key={piece.key} so the minutes reset per piece.
//   <PieceMenu piece={piece} plannedTodayMin={45} onClose={() => ...} />
import { useState } from 'react'
import { Button, Divider, MinutesStepper, Sheet, Stack } from '../../ui'
import { pieceName } from './pieces'
import type { Piece } from './pieces'
import { usePieceActions } from './usePieceActions'

export interface PieceMenuProps {
  piece: Piece
  /** Minutes planned for the task today; recorded as pushed by "Not today". */
  plannedTodayMin: number
  /** Only today's pieces can be moved to tomorrow. */
  canPush: boolean
  onClose: () => void
}

export function PieceMenu({ piece, plannedTodayMin, canPush, onClose }: PieceMenuProps) {
  const actions = usePieceActions()
  const [minutes, setMinutes] = useState(piece.minutes)
  const run = (fn: () => void) => () => {
    fn()
    onClose()
  }
  const homework = piece.kind === 'homework'

  return (
    <Sheet open onClose={onClose} title={pieceName(piece)}>
      <Stack gap={4}>
        <MinutesStepper label="Minutes spent" value={minutes} onChange={setMinutes} step={5} min={0} max={600} />
        <Stack gap={2}>
          <Button fullWidth onClick={run(() => actions.logAndFinish(piece, minutes))}>
            Log and finish
          </Button>
          {homework ? (
            <Button fullWidth variant="secondary" onClick={run(() => actions.nothingAssigned(piece))}>
              Nothing assigned
            </Button>
          ) : (
            <Button fullWidth variant="secondary" disabled={minutes <= 0} onClick={run(() => actions.logMore(piece, minutes))}>
              Log it (more to do)
            </Button>
          )}
        </Stack>
        {homework ? null : (
          <>
            <Divider />
            <Stack gap={1}>
              <Button fullWidth variant="ghost" onClick={run(() => actions.finishTask(piece))}>
                Whole task finished
              </Button>
              <Button fullWidth variant="ghost" onClick={run(() => actions.needMore(piece))}>
                Need more time (add 15m)
              </Button>
              {canPush ? (
                <Button fullWidth variant="ghost" onClick={run(() => actions.notToday(piece, plannedTodayMin))}>
                  Not today, move to tomorrow
                </Button>
              ) : null}
              <Button fullWidth variant="ghost" onClick={run(() => actions.openTask(piece))}>
                Open task
              </Button>
            </Stack>
          </>
        )}
      </Stack>
    </Sheet>
  )
}
