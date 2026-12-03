// Full-screen calm view of one piece, with an optional timer. The timer only pre-fills the
// minutes field; nothing is logged until a button is pressed.
//   <FocusView piece={piece} miniMin={15} onClose={...} />   miniMin: "just 15 minutes", counts down
import { useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { fmtClock, fmtMin } from '../../engine/time'
import { Badge, Button, MinutesStepper, Sheet, Stack, Text } from '../../ui'
import type { Piece } from '../items/pieces'
import { usePieceActions } from '../items/usePieceActions'
import { plannedMinForTask } from '../items/pieces'
import { useSchedule } from '../../store'
import { focusButtons, fmtTimer, timerMinutes } from './logic'
import { useStopwatch } from './useStopwatch'
import './today.css'

export interface FocusViewProps {
  piece: Piece
  miniMin?: number
  onClose: () => void
}

/** Mount with key={piece.key}. */
export function FocusView({ piece, miniMin, onClose }: FocusViewProps) {
  const actions = usePieceActions()
  const schedule = useSchedule()
  const watch = useStopwatch()
  const [manual, setManual] = useState<number | undefined>()
  const mini = miniMin !== undefined
  const minutes = manual ?? (watch.elapsedSec > 0 ? timerMinutes(watch.elapsedSec) : piece.minutes)
  const shown = mini ? Math.max(0, miniMin * 60 - watch.elapsedSec) : watch.elapsedSec
  const homework = piece.kind === 'homework'
  const buttons = focusButtons(mini, homework)
  const plannedToday = piece.taskId ? plannedMinForTask(schedule.days[0]?.blocks ?? [], piece.taskId) || piece.minutes : piece.minutes
  const run = (fn: () => void) => () => {
    fn()
    onClose()
  }

  return (
    <Sheet open onClose={onClose} title={mini ? `Just ${miniMin} minutes` : 'Focus'}>
      <div className="focus-view">
        <Stack gap={5}>
          <Stack gap={2}>
            {piece.courseName ? (
              <div>
                <Badge course={piece.courseColor}>{piece.courseName}</Badge>
              </div>
            ) : null}
            <Text variant="title" as="h3">
              {homework ? 'Homework' : piece.title}
            </Text>
            {!homework && piece.chunkTitle && piece.chunkTitle !== piece.title ? <Text variant="lead">{piece.chunkTitle}</Text> : null}
            <Text muted numeric>
              {fmtMin(piece.minutes)} planned
              {piece.start ? `, ${fmtClock(piece.start)}` : ''}
            </Text>
          </Stack>

          <div className="focus-timer">
            <p className="focus-time" role="timer" aria-label={mini ? 'Time left' : 'Time spent'}>
              {fmtTimer(mini && watch.elapsedSec === 0 ? miniMin * 60 : shown)}
            </p>
            <Button
              variant="secondary"
              icon={watch.running ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
              onClick={watch.running ? watch.pause : watch.start}
            >
              {watch.running ? 'Pause timer' : watch.elapsedSec > 0 ? 'Resume timer' : 'Start timer'}
            </Button>
            {mini ? (
              <Text variant="small" muted>
                Stop when the timer ends if you want to. Anything you log counts.
              </Text>
            ) : (
              <Text variant="small" muted>
                The timer only fills in the minutes below. Nothing is logged until you press a button.
              </Text>
            )}
          </div>

          <MinutesStepper label="Minutes to log" value={minutes} onChange={setManual} step={5} min={0} max={600} />

          <Stack gap={2}>
            {[buttons.primary, buttons.secondary].flatMap((b, i) =>
              b ? (
                <Button
                  key={b.kind}
                  size={i === 0 ? 'lg' : undefined}
                  variant={i === 0 ? undefined : 'secondary'}
                  fullWidth
                  disabled={b.kind === 'logMore' && minutes <= 0}
                  onClick={run(() => (b.kind === 'done' ? actions.done(piece, minutes) : actions.logMore(piece, minutes)))}
                >
                  {b.label}
                </Button>
              ) : [],
            )}
            {homework ? (
              <Button variant="ghost" fullWidth onClick={run(() => actions.nothingAssigned(piece))}>
                Nothing assigned
              </Button>
            ) : (
              <Button variant="ghost" fullWidth onClick={run(() => actions.notToday(piece, plannedToday))}>
                Not today, move to tomorrow
              </Button>
            )}
          </Stack>
        </Stack>
      </div>
    </Sheet>
  )
}
