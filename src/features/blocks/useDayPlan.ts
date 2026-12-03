// One shared schedule computation per (state, now), so many DayBlocks cards do not each recompute it.
import { computeSchedule } from '../../engine/schedule'
import { useNow, useStore } from '../../store'
import type { AppState, DayPlan, ISODate, Schedule } from '../../types'

const cache = new WeakMap<AppState, Map<string, Schedule>>()

export function useSharedSchedule(): Schedule {
  const state = useStore((s) => s.state)
  const now = useNow()
  let m = cache.get(state)
  if (!m) {
    m = new Map()
    cache.set(state, m)
  }
  let sch = m.get(now)
  if (!sch) {
    sch = computeSchedule(state, now)
    m.set(now, sch)
  }
  return sch
}

export function useDayPlan(date: ISODate): DayPlan | undefined {
  return useSharedSchedule().days.find((d) => d.date === date)
}
