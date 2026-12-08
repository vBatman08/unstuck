// Runs coach FixActions. Every change that can be undone offers Undo in a toast.
import { useCallback } from 'react'
import type { FixAction, ISODate } from '../../types'
import { blocksForDate, computeSchedule } from '../../engine/schedule'
import { dateOf, fmtMin } from '../../engine/time'
import { navigate } from '../../lib/router'
import { useNow, useStore } from '../../store'
import { useToast } from '../../ui'
import { clearMovedToday, setMovedToday, stillPlanned } from '../recap/moved'
import { addedTimeText } from './fixes'

const totalMin = (date: ISODate): number =>
  blocksForDate(useStore.getState().state, date).reduce((n, b) => n + b.minutes, 0)

/** Adds time to a day and shows a toast with Undo. Returns minutes actually added. */
export function useAddTime(): (date: ISODate, minutes: number) => number {
  const act = useStore((s) => s.act)
  const toast = useToast()
  const now = useNow()
  const today = dateOf(now)
  return useCallback(
    (date, minutes) => {
      const before = totalMin(date)
      act.quickAddTime({ date, minutes, now })
      const added = totalMin(date) - before
      if (added <= 0) {
        toast.show(`Could not add ${fmtMin(minutes)} ${date === today ? 'today' : 'on that day'}: the day ends at 11:59pm.`)
        return 0
      }
      toast.show(addedTimeText(added, date, today), {
        action: { label: 'Undo', onClick: () => act.removeTime({ date, minutes: added }) },
      })
      return added
    },
    [act, toast, now, today],
  )
}

export function useFixAction(): (action: FixAction) => void {
  const act = useStore((s) => s.act)
  const toast = useToast()
  const now = useNow()
  const today = dateOf(now)
  const addTime = useAddTime()

  return useCallback(
    (a: FixAction) => {
      switch (a.type) {
        case 'addTime':
          addTime(a.date, a.minutes)
          return
        case 'cutTask': {
          const task = useStore.getState().state.tasks.find((t) => t.id === a.taskId)
          act.setTaskCut({ id: a.taskId, cut: true })
          toast.show(`Cut ${task?.title ?? 'task'} from the plan`, {
            action: { label: 'Undo', onClick: () => act.setTaskCut({ id: a.taskId, cut: false }) },
          })
          return
        }
        case 'openCutList':
          navigate('/tasks?cut=1')
          return
        case 'openTask':
          navigate(`/tasks?open=${encodeURIComponent(a.taskId)}`)
          return
        case 'startSmall':
          navigate(`/today?focus=${encodeURIComponent(a.chunkId)}&min=${a.minutes}`)
          return
        case 'endDay':
          setMovedToday(today, stillPlanned(computeSchedule(useStore.getState().state, now).days, today))
          act.endDay({ date: today })
          navigate('/today?recap=1')
          toast.show('Today is closed. What was left moves to your next free time.', {
            action: { label: 'Undo', onClick: () => { clearMovedToday(); act.resumeDay() } },
          })
          return
        case 'openEarlierHomework':
          navigate('/today?earlier=1')
          return
      }
    },
    [act, toast, today, now, addTime],
  )
}
