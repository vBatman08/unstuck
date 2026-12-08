// "Want to work during your free period today?" One calm line with two buttons at the top of the main page.
import { useEffect, useRef, useState } from 'react'
import { fmtClock, newId, dateOf, timeOf } from '../../engine/time'
import { useNow, useStore } from '../../store'
import { Button, TimeInput, useToast } from '../../ui'
import { FREE_PERIOD_MIN, FREE_TIME_ERRORS, checkFreeTime, settingsAfterUndo, shouldShowFreePeriod, startingTime, undoDayStep } from './freePeriod'
import './freeperiod.css'

export function FreePeriodCard() {
  const now = useNow()
  const today = dateOf(now)
  const state = useStore((s) => s.state)
  const act = useStore((s) => s.act)
  const toast = useToast()
  const [picking, setPicking] = useState(false)
  const [time, setTime] = useState(() => startingTime(state))
  const [error, setError] = useState<string | undefined>()
  // Keyboard focus follows the swap between the question and the time field. Not set on first render.
  const focusNext = useRef<'time' | 'yes' | null>(null)

  useEffect(() => {
    if (focusNext.current === null) return
    document.getElementById(focusNext.current === 'time' ? 'fp-time' : 'fp-yes')?.focus()
    focusNext.current = null
  }, [picking])

  if (!shouldShowFreePeriod(state, today)) return null
  const fp = state.settings.freePeriod ?? {}

  const answer = () => {
    act.updateSettings({ freePeriod: { ...fp, answered: today } })
  }

  const add = () => {
    const check = checkFreeTime(state, today, timeOf(now), time)
    if (check !== 'ok') {
      setError(FREE_TIME_ERRORS[check])
      return
    }
    const id = newId()
    const before = state.settings.freePeriod
    act.addBlock({ date: today, start: time, minutes: FREE_PERIOD_MIN, id })
    const added = useStore.getState().state.dayBlocks[today]?.some((b) => b.id === id)
    if (!added) {
      setError(FREE_TIME_ERRORS.toolate)
      return
    }
    act.updateSettings({ freePeriod: { ...fp, time, answered: today } })
    setError(undefined)
    setPicking(false)
    toast.show(`Added ${FREE_PERIOD_MIN} minutes at ${fmtClock(time)}.`, {
      action: {
        label: 'Undo',
        onClick: () => {
          if (undoDayStep(useStore.getState().state, today, id) === 'reset') act.resetDay({ date: today })
          else act.removeBlock({ date: today, id })
          act.updateSettings({ freePeriod: settingsAfterUndo(before, time) })
        },
      },
    })
  }

  return (
    <section className="fp" aria-label="Free period">
      {picking ? (
        <div className="fp-row">
          <TimeInput
            id="fp-time"
            label="Start time"
            value={time}
            onChange={(v) => {
              setTime(v)
              setError(undefined)
            }}
            error={error}
            className="fp-time"
          />
          <div className="fp-actions">
            <Button size="tiny" onClick={add}>Add {FREE_PERIOD_MIN} minutes</Button>
            <Button size="tiny" variant="ghost" onClick={() => { focusNext.current = 'yes'; setPicking(false); setError(undefined) }}>Back</Button>
          </div>
        </div>
      ) : (
        <div className="fp-row">
          <p className="fp-text">Want to work during your free period today?</p>
          <div className="fp-actions">
            <Button id="fp-yes" size="tiny" variant="secondary" onClick={() => { focusNext.current = 'time'; setPicking(true) }}>Yes</Button>
            <Button size="tiny" variant="secondary" onClick={answer}>No</Button>
            <Button
              size="tiny"
              variant="ghost"
              onClick={() => {
                act.updateSettings({ freePeriod: { ...fp, off: true } })
                toast.show("Okay, I won't ask again. To turn it back on, open Setup, then Study times.")
              }}
            >
              Don't ask again
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
