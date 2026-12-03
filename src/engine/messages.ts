// The coach. Every sentence is a fixed template filled with real numbers from the inputs.
// No randomness, no variation pools. See SPEC.md "Tone rules".
import type {
  Allocation,
  AppState,
  CoachMessage,
  DayPlan,
  FixAction,
  ISODate,
  ISODateTime,
  Reminder,
  Schedule,
  Task,
} from '../types'
import { pushedDaysInRow, uncheckedHomework } from './schedule'
import { addDays, addMinutes, at, dateOf, daysBetween, fmtClock, fmtDate, fmtDue, fmtMin, fmtRelDay } from './time'

const MAX_MESSAGES = 4
const LEVEL_ORDER: Record<CoachMessage['level'], number> = { critical: 0, warn: 1, ahead: 2, info: 3 }

interface Entry {
  msg: CoachMessage
  /** Deadline the message is about, for ordering within a level. */
  sortKey: ISODateTime
}

const roundUp30 = (min: number): number => Math.max(30, Math.ceil(min / 30) * 30)

/** 'today' | 'tomorrow' | 'on Wed' */
function onDay(date: ISODate, today: ISODate): string {
  const rel = fmtRelDay(date, today)
  return rel === 'today' || rel === 'tomorrow' ? rel : `on ${rel}`
}

/** 'today' | 'by tomorrow' | 'by Wed' */
function byDay(date: ISODate, today: ISODate): string {
  const rel = fmtRelDay(date, today)
  return rel === 'today' ? rel : `by ${rel}`
}

function addTimeAction(date: ISODate, minutes: number, today: ISODate): FixAction {
  return { type: 'addTime', date, minutes, label: `Add ${fmtMin(minutes)} ${onDay(date, today)}` }
}

const cutListAction = (): FixAction => ({ type: 'openCutList', label: 'Choose what to cut' })

/** Latest day before the deadline day that is not in the past. */
function lastDayBefore(due: ISODateTime, today: ISODate): ISODate {
  const prev = addDays(dateOf(due), -1)
  return prev < today ? today : prev
}

/** From tomorrow, the day with the fewest planned minutes before the deadline. Earliest wins ties. */
function leastLoadedDay(schedule: Schedule, today: ISODate, due: ISODateTime): ISODate {
  const tomorrow = addDays(today, 1)
  const dueDate = dateOf(due)
  const candidates = schedule.days.filter((d) => d.date >= tomorrow && d.date < dueDate)
  if (candidates.length === 0) return today
  let best = candidates[0]
  for (const d of candidates) if (d.plannedMin < best.plannedMin) best = d
  return best.date
}

const allocMinutes = (day: DayPlan | undefined): number =>
  day ? day.blocks.reduce((sum, pb) => sum + pb.allocations.reduce((s, a) => s + a.minutes, 0), 0) : 0

function collect(state: AppState, schedule: Schedule): Entry[] {
  const today = schedule.today
  const yesterday = addDays(today, -1)
  const out: Entry[] = []
  const todayPlan = schedule.days.find((d) => d.date === today)
  const ended = todayPlan?.ended === true

  // Unfinished, un-cut tasks. A test whose time has passed is dropped: it gets no message.
  const open: Task[] = state.tasks.filter((t) => {
    const st = schedule.tasks[t.id]
    return !t.cut && st !== undefined && !st.done && !st.passed
  })
  const workRemains = open.some((t) => schedule.tasks[t.id].remainingMin > 0)
  const anyShort = open.some((t) => schedule.tasks[t.id].shortfallMin > 0)

  // Overdue, runs late, doesn't fit.
  for (const task of open) {
    const st = schedule.tasks[task.id]
    if (st.overdue || (st.shortfallMin > 0 && st.minutesToDue <= 0)) {
      out.push({
        sortKey: task.due,
        msg: {
          id: `unfit:${task.id}`,
          level: 'critical',
          text: `${task.title} was due ${fmtDue(task.due)}. ${fmtMin(st.remainingMin)} of it is still open. It's first in line today.`,
          actions: [
            { type: 'openTask', taskId: task.id, label: 'Move the due date' },
            { type: 'cutTask', taskId: task.id, label: `Cut ${task.title}` },
          ],
        },
      })
      continue
    }
    if (st.shortfallMin <= 0) continue
    const addMin = roundUp30(st.shortfallMin)
    const day = lastDayBefore(task.due, today)
    const text =
      task.kind === 'test'
        ? `${task.title} doesn't fit before ${fmtDue(task.due)}. You're ${fmtMin(st.shortfallMin)} short. Add ${fmtMin(addMin)} ${byDay(day, today)} or cut something.`
        : `${task.title} runs ${fmtMin(st.shortfallMin)} past its ${fmtDue(task.due)} deadline. Add ${fmtMin(addMin)} ${byDay(day, today)} or cut something.`
    out.push({
      sortKey: task.due,
      msg: { id: `unfit:${task.id}`, level: 'critical', text, actions: [addTimeAction(day, addMin, today), cutListAction()] },
    })
  }

  // Pushing too much.
  // When anything is short, the unfit messages already state the cost and carry the fix.
  if (!anyShort && schedule.pushedLast3DaysMin >= 45) {
    const level: CoachMessage['level'] = schedule.pushedLast3DaysMin >= 150 ? 'critical' : 'warn'
    const tight = open
      .filter((t) => {
        const st = schedule.tasks[t.id]
        const b = st.bufferDays
        // A negative buffer means the work ends after the deadline: not "ends the day of".
        return st.shortfallMin <= 0 && b !== undefined && b >= 0 && b <= 1
      })
      .sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : 0))
    const task = tight[0]
    if (task) {
      const buffer = schedule.tasks[task.id].bufferDays as number
      const when = buffer === 1 ? 'the night before' : 'the day of'
      const what = task.kind === 'test' ? 'the test' : 'the deadline'
      const day = leastLoadedDay(schedule, today, task.due)
      out.push({
        sortKey: task.due,
        msg: {
          id: 'pushed',
          level,
          text: `You've pushed ${fmtMin(schedule.pushedThisWeekMin)} this week. ${task.title} now ends ${when} ${what}. Add 1h ${onDay(day, today)} or cut something.`,
          actions: [addTimeAction(day, 60, today), cutListAction()],
        },
      })
    } else if (schedule.lastDeadline !== undefined) {
      out.push({
        sortKey: `${schedule.lastDeadline}T23:59`,
        msg: {
          id: 'pushed',
          level,
          text: `You've pushed ${fmtMin(schedule.pushedLast3DaysMin)} in the last 3 days. The plan absorbed it. That leaves ${fmtMin(schedule.totalFreeMin)} of slack before ${fmtDate(schedule.lastDeadline)}.`,
          actions: [addTimeAction(today, 30, today), addTimeAction(today, 60, today)],
        },
      })
    }
  }

  // Stuck: pushed several days running.
  for (const task of open) {
    const st = schedule.tasks[task.id]
    if (st.remainingMin <= 0) continue
    const first = task.chunks.find((c) => !c.done)
    if (!first) continue
    const n = pushedDaysInRow(state, task.id, today)
    if (n < 2) continue
    out.push({
      sortKey: task.due,
      msg: {
        id: `stuck:${task.id}`,
        level: 'warn',
        text: `${task.title} has been pushed ${n} days in a row. Start with just the first 15 minutes.`,
        actions: [{ type: 'startSmall', taskId: task.id, chunkId: first.id, minutes: 15, label: 'Start 15 minutes' }],
      },
    })
  }

  // Behind the clock.
  if (!ended && schedule.behindClockMin > 0) {
    out.push({
      sortKey: `${today}T23:59`,
      msg: {
        id: 'behind',
        level: 'warn',
        text: `${fmtMin(schedule.behindClockMin)} of today's plan was set for earlier today. Keep going, or end the day and it moves to your next free time and counts as pushed.`,
        actions: [addTimeAction(today, 30, today), { type: 'endDay', label: 'End today' }],
      },
    })
  }

  // Tight.
  for (const task of open) {
    const st = schedule.tasks[task.id]
    if (st.shortfallMin > 0 || st.remainingMin <= 0) continue
    if (st.slackMin >= 30) continue
    if (st.minutesToDue <= 0 || st.minutesToDue > 3 * 1440) continue
    out.push({
      sortKey: task.due,
      msg: {
        id: `tight:${task.id}`,
        level: 'warn',
        text: `${task.title} fits with ${fmtMin(st.slackMin)} to spare. Anything pushed from here goes past the deadline.`,
        actions: [addTimeAction(lastDayBefore(task.due, today), 30, today), cutListAction()],
      },
    })
  }

  // Low slack: nothing is short, but little free time is left.
  if (!anyShort && workRemains && schedule.lastDeadline !== undefined && schedule.totalFreeMin < 120) {
    const last = schedule.lastDeadline
    const candidates = schedule.days.filter((d) => d.date >= today && d.date < last && !(d.date === today && ended))
    let best: DayPlan | undefined = candidates[0]
    for (const d of candidates) if (best && d.plannedMin < best.plannedMin) best = d
    out.push({
      sortKey: `${last}T23:59`,
      msg: {
        id: 'low-slack',
        level: 'warn',
        text: `Only ${fmtMin(schedule.totalFreeMin)} of unplanned time left before ${fmtDate(last)}. One missed day pushes something late.`,
        actions: [addTimeAction(best ? best.date : today, 30, today)],
      },
    })
  }

  // Homework overflow.
  if (todayPlan && todayPlan.homeworkOverflowMin > 0) {
    const over = todayPlan.homeworkOverflowMin
    const addMin = roundUp30(over)
    out.push({
      sortKey: `${today}T23:59`,
      msg: {
        id: 'hw-overflow',
        level: 'warn',
        text: `Today's homework doesn't fit in today's blocks. You're ${fmtMin(over)} short. Add ${fmtMin(addMin)} today.`,
        actions: [addTimeAction(today, addMin, today)],
      },
    })
  }

  // Ahead: a real buffer, work remaining, and time logged on it today or yesterday.
  let hasAhead = false
  for (const task of open) {
    const st = schedule.tasks[task.id]
    if (st.remainingMin <= 0 || st.bufferDays === undefined || st.bufferDays < 2) continue
    const chunkIds = new Set(task.chunks.map((c) => c.id))
    const recent = state.workLog.some(
      (w) => w.chunkId !== undefined && chunkIds.has(w.chunkId) && w.minutes > 0 && (w.date === today || w.date === yesterday),
    )
    if (!recent) continue
    hasAhead = true
    out.push({
      sortKey: task.due,
      msg: {
        id: `ahead:${task.id}`,
        level: 'ahead',
        text: `You're ${st.bufferDays} days ahead on ${task.title}.`,
        actions: [],
      },
    })
  }

  // Day ended / day done / nothing planned.
  let hasDayDone = false
  if (todayPlan && ended) {
    out.push({
      sortKey: `${today}T23:59`,
      msg: { id: 'day-ended', level: 'info', text: 'Today is closed. What was left moved to the next free time.', actions: [] },
    })
  } else if (todayPlan) {
    const planned = allocMinutes(todayPlan)
    const logged = state.workLog.filter((w) => w.date === today).reduce((s, w) => s + w.minutes, 0)
    if (planned === 0 && todayPlan.homeworkOverflowMin === 0) {
      if (logged > 0) {
        hasDayDone = true
        out.push({
          sortKey: `${today}T23:59`,
          msg: { id: 'day-done', level: 'info', text: `Today's plan is done: ${fmtMin(logged)}.`, actions: [] },
        })
      } else {
        const openMin = open.reduce((s, t) => s + schedule.tasks[t.id].remainingMin, 0)
        if (openMin > 0) {
          const usable = todayPlan.blocks.reduce((s, pb) => s + pb.usableMin, 0)
          const lead = usable > 0 ? 'Nothing is planned for today.' : 'No work time is set for today.'
          out.push({
            sortKey: `${today}T23:59`,
            msg: {
              id: 'nothing-today',
              level: 'info',
              text: `${lead} ${fmtMin(openMin)} of work is still open.`,
              actions: [addTimeAction(today, roundUp30(Math.min(openMin, 60)), today)],
            },
          })
        }
      }
    }
  }

  // Unchecked homework from earlier days.
  const unchecked = uncheckedHomework(state, today).length
  if (unchecked > 0) {
    out.push({
      sortKey: `${today}T23:59`,
      msg: {
        id: 'hw-unchecked',
        level: 'info',
        text:
          unchecked === 1
            ? '1 homework item from an earlier day is unchecked. Check it off or mark it as nothing assigned.'
            : `${unchecked} homework items from earlier days are unchecked. Check them off or mark them as nothing assigned.`,
        actions: [{ type: 'openEarlierHomework', label: unchecked === 1 ? 'Review it' : 'Review them' }],
      },
    })
  }

  // On track: nothing wrong, work remains, and no more specific good news is showing.
  const hasAlert = out.some((e) => e.msg.level === 'critical' || e.msg.level === 'warn')
  if (!hasAlert && workRemains && !hasAhead && !hasDayDone && schedule.lastDeadline !== undefined) {
    out.push({
      sortKey: `${today}T23:59`,
      msg: {
        id: 'on-track',
        level: 'info',
        text: `On track. Everything fits with ${fmtMin(schedule.totalFreeMin)} to spare.`,
        actions: [],
      },
    })
  }

  return out
}

function sortEntries(entries: Entry[]): Entry[] {
  return [...entries].sort((a, b) => {
    const l = LEVEL_ORDER[a.msg.level] - LEVEL_ORDER[b.msg.level]
    if (l !== 0) return l
    if (a.sortKey !== b.sortKey) return a.sortKey < b.sortKey ? -1 : 1
    return a.msg.id < b.msg.id ? -1 : a.msg.id > b.msg.id ? 1 : 0
  })
}

export function buildMessages(state: AppState, schedule: Schedule, _now: ISODateTime): CoachMessage[] {
  return sortEntries(collect(state, schedule))
    .slice(0, MAX_MESSAGES)
    .map((e) => e.msg)
}

function allocLabel(state: AppState, a: Allocation): string {
  if (a.kind === 'homework') {
    const course = state.courses.find((c) => c.id === a.courseId)
    return `${course ? course.name : 'Course'} homework, ${fmtMin(a.minutes)}`
  }
  const task = state.tasks.find((t) => t.id === a.taskId)
  const chunk = task?.chunks.find((c) => c.id === a.chunkId)
  if (!task) return `Work, ${fmtMin(a.minutes)}`
  return chunk ? `${task.title}: ${chunk.title}, ${fmtMin(a.minutes)}` : `${task.title}, ${fmtMin(a.minutes)}`
}

export function buildReminders(state: AppState, schedule: Schedule, now: ISODateTime): Reminder[] {
  const out: Reminder[] = []
  const today = schedule.today
  const tomorrow = addDays(today, 1)
  const { blockStart, fallingBehind } = state.settings.reminders

  if (blockStart) {
    for (const day of schedule.days) {
      if (day.date !== today && day.date !== tomorrow) continue
      if (day.ended) continue
      for (const pb of day.blocks) {
        if (pb.allocations.length === 0) continue
        const start = at(day.date, pb.block.start)
        if (start <= now) continue
        const shown = pb.allocations.slice(0, 2).map((a) => `${allocLabel(state, a)}.`)
        const extra = pb.allocations.length - 2
        if (extra > 0) shown.push(`Plus ${extra} more.`)
        shown.push('Starts now.')
        const total = pb.allocations.reduce((s, a) => s + a.minutes, 0)
        out.push({
          at: start,
          kind: 'blockStart',
          title: `Work block, ${fmtMin(total)}`,
          body: shown.join(' '),
          tag: `block:${pb.block.id}`,
        })
      }
    }
  }

  if (fallingBehind) {
    const todayPlan = schedule.days.find((d) => d.date === today)
    const planned = allocMinutes(todayPlan)
    const unchecked = planned > 0 ? planned : schedule.behindClockMin
    if (todayPlan && !todayPlan.ended && unchecked > 0 && todayPlan.blocks.length > 0) {
      let end = ''
      for (const pb of todayPlan.blocks) {
        const e = addMinutes(at(today, pb.block.start), pb.block.minutes)
        if (e > end) end = e
      }
      if (end > now) {
        out.push({
          at: end,
          kind: 'fallingBehind',
          title: `Today's plan, ${fmtClock(end.slice(11, 16))}`,
          body: `${fmtMin(unchecked)} of today's plan is still unchecked. Check it off or push it to tomorrow.`,
          tag: `behind:${today}`,
        })
      }
    }
    for (const e of collect(state, schedule)) {
      if (e.msg.level !== 'critical') continue
      out.push({
        at: now,
        kind: 'fallingBehind',
        title: 'Plan needs a decision',
        body: e.msg.text,
        tag: `critical:${e.msg.id}:${today}`,
      })
    }
  }

  return out.sort((a, b) => (a.at !== b.at ? (a.at < b.at ? -1 : 1) : a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0))
}

export function shouldShowSupportAsk(state: AppState, schedule: Schedule): boolean {
  if (state.settings.supportAskShown) return false

  // Nothing critical.
  if (collect(state, schedule).some((e) => e.msg.level === 'critical')) return false

  // Never while today's plan is unfinished.
  const todayPlan = schedule.days.find((d) => d.date === schedule.today)
  if (todayPlan && (allocMinutes(todayPlan) > 0 || todayPlan.homeworkOverflowMin > 0)) return false

  const doneChunks = state.tasks.reduce((s, t) => s + t.chunks.filter((c) => c.done).length, 0)
  if (doneChunks >= 25) return true

  const yesterday = addDays(schedule.today, -1)
  const groups = new Map<string, Task[]>()
  for (const t of state.tasks) {
    const g = t.source.groupId
    if (!g) continue
    const list = groups.get(g)
    if (list) list.push(t)
    else groups.set(g, [t])
  }
  for (const tasks of groups.values()) {
    if (tasks.length < 3) continue
    if (!tasks.every((t) => !t.cut && t.chunks.length > 0 && t.chunks.every((c) => c.done))) continue
    let latest = ''
    for (const t of tasks) for (const c of t.chunks) if (c.doneOn && c.doneOn > latest) latest = c.doneOn
    if (latest !== '' && daysBetween(latest, schedule.today) <= daysBetween(yesterday, schedule.today)) return true
  }
  return false
}
