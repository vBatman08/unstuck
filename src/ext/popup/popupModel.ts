// Pure logic for the toolbar popup: what to show for a given state, schedule and clock.
// No React, no clock reads. It mirrors the Today card's numbers so both always agree.
import { uncheckedHomework } from '../../engine/schedule'
import { dateOf, fmtDate, fmtMin } from '../../engine/time'
import { buildPiece, flattenAllocations } from '../../features/items/pieces'
import type { Piece } from '../../features/items/pieces'
import { doneToday } from '../../features/today/logic'
import type { AppState, CoachMessage, ISODateTime, Schedule } from '../../types'

export type PopupModel =
  | { kind: 'setup'; message: string }
  | {
      kind: 'plan'
      heading: string
      /** "<work time> of work time · <done> done · <planned> still planned" */
      summary: string
      pieces: Piece[]
      /** Shown instead of the rows when there are none (never empty for a closed or empty day). */
      emptyText?: string
      earlierCount: number
      warning?: string
      doneCount: number
    }

export const SETUP_TEXT = 'Set up Unstuck to see today\'s plan here.'

/** Same wording as the Today card for each empty state. */
export function emptyText(opts: { ended: boolean; hasBlocks: boolean }): string {
  if (opts.ended) return 'Today is closed. What was left moved to your next free time.'
  if (!opts.hasBlocks) return 'No work time set for today.'
  return 'Nothing left for today. Add time to work ahead.'
}

export function buildPopupModel(state: AppState, schedule: Schedule, messages: CoachMessage[], now: ISODateTime): PopupModel {
  if (!state.settings.onboarded) return { kind: 'setup', message: SETUP_TEXT }

  const today = dateOf(now)
  const dayPlan = schedule.days.find((d) => d.date === today)
  const blocks = dayPlan?.blocks ?? []
  const ended = dayPlan?.ended === true || state.endedDay === today
  const pieces = ended ? [] : flattenAllocations(blocks).flatMap((a, i) => buildPiece(state, a, today, i) ?? [])

  const done = doneToday(state, today)
  const loggedToday = state.workLog.reduce((n, w) => (w.date === today ? n + w.minutes : n), 0)
  const capacity = blocks.reduce((n, b) => n + b.usableMin, 0) + loggedToday
  const plannedMin = dayPlan?.plannedMin ?? 0

  const top = messages[0]
  const warning = top && (top.level === 'warn' || top.level === 'critical') ? top.text : undefined

  return {
    kind: 'plan',
    heading: `Today · ${fmtDate(today)}`,
    summary: `${fmtMin(capacity)} of work time · ${fmtMin(loggedToday)} done · ${fmtMin(plannedMin)} still planned`,
    pieces,
    emptyText:
      pieces.length > 0
        ? undefined
        : emptyText({ ended, hasBlocks: blocks.length > 0 }),
    earlierCount: uncheckedHomework(state, today).length,
    warning,
    doneCount: done.length,
  }
}

/** "3 earlier homework not checked off" */
export const earlierLine = (n: number): string => `${n} earlier homework not checked off`

/** "2 done today" */
export const doneLine = (n: number): string => `${n} done today`
