// The Schedule view: warning, Today card, Coming up, nudges and a collapsed "How it works".
//   <ScheduleView />     no props
// Route queries handled here: ?focus=<chunkId>&min=15 opens the focus timer, ?earlier=1 opens and
// scrolls to earlier homework.
import { useMemo, useState } from 'react'
import { Sun } from 'lucide-react'
import { dateOf } from '../../engine/time'
import { navigate, useRouteQuery } from '../../lib/router'
import { useNow, useStore } from '../../store'
import { Button, Disclosure, EmptyState } from '../../ui'
import { CoachMessages } from '../coach/CoachMessages'
import { pieceFromChunk } from '../items/pieces'
import type { Piece } from '../items/pieces'
import { HomeNudges } from '../nudges/HomeNudges'
import { FocusBarHost } from '../today/FocusBarHost'
import { FocusView } from '../today/FocusView'
import { ComingUp } from './ComingUp'
import { TodayCard } from './TodayCard'
import './schedule.css'

export function ScheduleView() {
  const now = useNow()
  const today = dateOf(now)
  const state = useStore((s) => s.state)
  const query = useRouteQuery()
  const [localFocus, setLocalFocus] = useState<Piece | undefined>()
  const [localMini, setLocalMini] = useState<number | undefined>()

  const focusId = query.get('focus')
  const miniMin = Number(query.get('min')) > 0 ? Number(query.get('min')) : undefined
  const queryFocus = useMemo(
    () => (focusId ? pieceFromChunk(state, focusId, miniMin ?? 15, today) : undefined),
    [focusId, miniMin, state, today],
  )
  const focus = queryFocus ?? localFocus
  const closeFocus = () => {
    setLocalFocus(undefined)
    setLocalMini(undefined)
    if (focusId) navigate('/today', { replace: true })
  }

  const noTasks = state.tasks.length === 0 && state.courses.every((c) => c.dailyHomeworkMin === 0)

  return (
    <div className="sc-sched">
      <FocusBarHost
        hidden={focus !== undefined}
        onOpen={(piece, mini) => {
          setLocalMini(mini)
          setLocalFocus(piece)
        }}
      />
      <CoachMessages />
      {noTasks ? (
        <EmptyState
          icon={<Sun width="100%" height="100%" />}
          title="No work yet"
          action={<Button onClick={() => navigate('/tasks?add=1')}>Add work</Button>}
        >
          Add your first piece of work.
        </EmptyState>
      ) : (
        <>
          <TodayCard forceEarlier={query.get('earlier') === '1'} onStart={(p) => {
              setLocalMini(undefined)
              setLocalFocus(p)
            }}
          />
          <ComingUp
            onStart={(p) => {
              setLocalMini(undefined)
              setLocalFocus(p)
            }}
          />
        </>
      )}
      <HomeNudges />
      <Disclosure quiet summary="How it works">
        <p className="sc-muted sc-sched-how">
          Add or remove time blocks on any day and the plan re-sorts itself, putting whatever is due soonest first. Check off a piece when you do it, or use the ⋯ menu to log a different amount of time, finish a task early or move it to tomorrow. Anything you don't finish rolls forward on its own, and checking off something from a later day counts as working ahead today.
        </p>
      </Disclosure>
      {focus ? <FocusView key={focus.key} piece={focus} miniMin={queryFocus ? (miniMin ?? 15) : localMini} onClose={closeFocus} /> : null}
    </div>
  )
}
