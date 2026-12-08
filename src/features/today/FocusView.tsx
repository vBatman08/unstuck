// Full-screen calm view of one piece, with an optional timer (work and breaks, saved so it
// survives closing). The timer only pre-fills the minutes field; nothing is logged until a button
// is pressed, and those buttons end the timer.
//   <FocusView piece={piece} miniMin={15} onClose={...} />   miniMin: "just 15 minutes", counts down
import { useEffect, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { fmtClock, fmtMin } from '../../engine/time'
import { Button, ChipGroup, ConfirmDialog, MinutesStepper, Sheet, Stack, Tag, Text } from '../../ui'
import type { Piece } from '../items/pieces'
import { usePieceActions } from '../items/usePieceActions'
import { pieceName, plannedMinForTask } from '../items/pieces'
import { useSchedule, useStore } from '../../store'
import { focusButtons, fmtTimer, timerMinutes } from './logic'
import {
  clearFocusSession,
  pauseSession,
  phaseAt,
  phaseLine,
  prefillMinutes,
  resumeSession,
  startSession,
  useFocusSession,
  writeFocusSession,
} from './focusSession'
import type { FocusRhythm } from './focusSession'
import { sessionMatchesPiece, targetOfPiece } from './sessionTarget'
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
  const act = useStore((s) => s.act)
  const savedRhythm = useStore((s) => s.state.settings.focusRhythm) ?? '25-5'
  const { session, nowMs } = useFocusSession()
  const [chosen, setChosen] = useState<FocusRhythm | undefined>()
  const [manual, setManual] = useState<number | undefined>()
  const [askStop, setAskStop] = useState(false)
  const mini = miniMin !== undefined
  const mine = session && sessionMatchesPiece(session, piece) ? session : null
  const rhythm: FocusRhythm = mine ? mine.rhythm : (chosen ?? savedRhythm)
  const ph = mine ? phaseAt(mine, nowMs) : null
  const running = mine !== null && !mine.pausedAt
  const spent = ph?.workSec ?? 0
  const pre = spent > 0 ? prefillMinutes(timerMinutes(spent), piece.minutes) : { minutes: piece.minutes, clamped: false }
  const minutes = manual ?? pre.minutes
  const noBreaks = mini || rhythm === 'none'
  const shown = mini ? (ph ? ph.leftSec : miniMin * 60) : noBreaks ? spent : (ph ? ph.leftSec : 0)

  // One line at each change of phase, announced politely. Not on first showing.
  const lastPhase = useRef(ph?.phase)
  const [note, setNote] = useState('')
  const phaseNow = ph?.phase
  useEffect(() => {
    if (phaseNow === undefined) {
      lastPhase.current = undefined
      setNote('')
      return
    }
    if (lastPhase.current !== undefined && lastPhase.current !== phaseNow) setNote(phaseLine(rhythm, phaseNow))
    lastPhase.current = phaseNow
  }, [phaseNow, rhythm])

  const start = () => writeFocusSession(startSession(piece.key, pieceName(piece), rhythm, Date.now(), miniMin, targetOfPiece(piece)))
  const other = session && !mine ? session : null
  const pick = (r: FocusRhythm) => {
    setChosen(r)
    act.updateSettings({ focusRhythm: r })
  }
  const toggle = () => {
    if (!mine) return other ? setAskStop(true) : start()
    writeFocusSession(running ? pauseSession(mine, Date.now()) : resumeSession(mine, Date.now()))
  }
  const homework = piece.kind === 'homework'
  const buttons = focusButtons(mini, homework)
  const plannedToday = piece.taskId ? plannedMinForTask(schedule.days[0]?.blocks ?? [], piece.taskId) || piece.minutes : piece.minutes
  const run = (fn: () => void) => () => {
    fn()
    if (mine) clearFocusSession()
    onClose()
  }

  return (
    <Sheet open onClose={onClose} title={mini ? `Just ${miniMin} minutes` : 'Focus'}>
      <div className="focus-view">
        <Stack gap={5}>
          <Stack gap={2}>
            {piece.courseName ? (
              <div>
                <Tag color={piece.courseColor ?? 0}>{piece.courseName}</Tag>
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
            {!mini && !mine ? (
              <ChipGroup
                label="Breaks"
                value={rhythm}
                onChange={pick}
                options={[
                  { value: '25-5', label: '25 / 5' },
                  { value: '45-10', label: '45 / 10' },
                  { value: 'none', label: 'No breaks' },
                ]}
              />
            ) : null}
            {ph && !noBreaks ? (
              <Text variant="small" muted>
                {ph.phase === 'work' ? 'Work' : 'Break'}
              </Text>
            ) : null}
            <p
              className="focus-time"
              role="timer"
              aria-label={mini ? 'Time left' : noBreaks ? 'Time spent' : ph?.phase === 'break' ? 'Break time left' : 'Work time left'}
            >
              {fmtTimer(shown)}
            </p>
            <p className="focus-note" role="status" aria-live="polite">
              {note}
            </p>
            <Button variant="secondary" icon={running ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />} onClick={toggle}>
              {running ? 'Pause timer' : mine ? 'Resume timer' : 'Start timer'}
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
          {pre.clamped && manual === undefined ? (
            <Text variant="small" muted>
              The timer ran to {fmtMin(timerMinutes(spent))}, longer than planned. Check the minutes.
            </Text>
          ) : null}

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
      <ConfirmDialog
        open={askStop && other !== null}
        title={`Stop the timer for ${other?.title ?? 'the other piece'}?`}
        confirmLabel="Stop it and start this one"
        cancelLabel="Keep it"
        onCancel={() => setAskStop(false)}
        onConfirm={() => {
          setAskStop(false)
          start()
        }}
      />
    </Sheet>
  )
}
