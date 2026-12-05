// One task in the All tasks view. Renders a table row (laptop) or a compact two-line row (phone).
//   <TaskRow task={t} course={c} status={schedule.tasks[t.id]} narrow selectMode selected onSelect onOpen onPutBack onToggleDone />
// Laptop rows must sit inside <table class="tk-table"><tbody>; phone rows inside <ul class="tk-list">.
import { CircleAlert, MoreHorizontal, TriangleAlert } from 'lucide-react'
import { dateOf, fmtClock, fmtDate, fmtMin, timeOf } from '../../engine/time'
import { Button, CheckCircle, Countdown, IconButton } from '../../ui'
import type { Course, Task, TaskStatus } from '../../types'
import { KIND_LABEL, isTaskDone, rowState, taskTotals } from './taskLogic'
import type { RowState } from './taskLogic'
import './tasks.css'

export interface TaskRowProps {
  task: Task
  course?: Course
  status?: TaskStatus
  /** Phone layout (two-line row) instead of a table row. */
  narrow?: boolean
  selectMode?: boolean
  selected?: boolean
  onSelect?: (selected: boolean) => void
  onOpen: () => void
  onPutBack?: () => void
  /** Called with the new state of the done checkbox. */
  onToggleDone?: (done: boolean) => void
}

/** The "Scheduled to finish" text and its tone. A marker icon accompanies every problem state. */
function finishInfo(state: RowState): { text: string; tone?: 'late' | 'ok' | 'muted'; marker?: 'late' | 'none' } {
  if (state.kind === 'cut') return { text: state.noPrep ? 'No prep' : 'Not scheduled', tone: 'muted' }
  if (state.kind === 'done') return { text: 'Done', tone: 'ok' }
  if (state.kind === 'passed') return { text: 'Passed', tone: 'muted' }
  if (state.late) {
    const when = state.finishDate ? fmtDate(state.finishDate) : state.overdue ? 'Overdue' : ''
    const text = state.finishDate ? `${when} (late)` : 'Late'
    return { text: state.lateMin > 0 ? `${text}: ${fmtMin(state.lateMin)} after the deadline` : text, tone: 'late', marker: 'late' }
  }
  if (state.noTime) return { text: state.unplacedMin > 0 ? `No time: ${fmtMin(state.unplacedMin)} unplaced` : 'No time', tone: 'late', marker: 'none' }
  if (state.finishDate) return { text: fmtDate(state.finishDate) }
  return { text: 'Nothing left to schedule', tone: 'muted' }
}

function FinishText({ state, prefix }: { state: RowState; prefix?: string }) {
  const info = finishInfo(state)
  return (
    <span className={info.tone ? `tk-fin tk-fin--${info.tone}` : 'tk-fin'}>
      {info.marker === 'late' ? <TriangleAlert aria-hidden="true" /> : info.marker === 'none' ? <CircleAlert aria-hidden="true" /> : null}
      {info.tone ? '' : prefix}
      {info.text}
    </span>
  )
}

export function TaskRow({ task, status, narrow, selectMode, selected, onSelect, onOpen, onPutBack, onToggleDone }: TaskRowProps) {
  const state = rowState(task, status)
  const { estMin, loggedMin } = taskTotals(task)
  const done = isTaskDone(task)
  const pct = estMin > 0 ? Math.min(100, Math.round((loggedMin / estMin) * 100)) : done ? 100 : 0
  const cls = `tk-row${task.cut ? ' tk-row--cut' : ''}${selected ? ' tk-row--selected' : ''}`
  const dueText = `${fmtDate(dateOf(task.due))}, ${fmtClock(timeOf(task.due))}`
  const press = selectMode ? () => onSelect?.(!selected) : onOpen

  const selectBox = selectMode ? (
    <input type="checkbox" className="tk-select" checked={!!selected} onChange={(e) => onSelect?.(e.target.checked)} aria-label={`Select ${task.title}`} />
  ) : null
  const doneBox = onToggleDone ? (
    <CheckCircle checked={done} label={done ? `Mark ${task.title} not finished` : `Mark ${task.title} finished`} onChange={onToggleDone} />
  ) : null
  const putBack =
    task.cut && onPutBack && !selectMode ? (
      <Button variant="secondary" size="tiny" onClick={onPutBack} aria-label={`Put back ${task.title}`}>
        Put back
      </Button>
    ) : null

  if (narrow) {
    const meta = [
      ...(task.noPrep ? [] : [`${fmtMin(loggedMin)} / ${fmtMin(estMin)}`]),
      `finish by ${fmtDate(dateOf(task.due))}`,
    ]
    return (
      <li className={cls}>
        <div className="tk-n-line1">
          {selectBox}
          {doneBox}
          <button type="button" className="tk-title" onClick={press}>
            {task.title}
            <span className="tk-kind">{KIND_LABEL[task.kind]}</span>
          </button>
          {putBack}
          <IconButton aria-label={`Open ${task.title}`} icon={<MoreHorizontal aria-hidden="true" />} onClick={press} />
        </div>
        <button type="button" className="tk-n-meta" onClick={press} tabIndex={-1} aria-hidden="true">
          {meta.map((m) => (
            <span className="tk-n-m" key={m}>
              {m}
            </span>
          ))}
          <span className="tk-n-m">
            <FinishText state={state} prefix="scheduled " />
          </span>
        </button>
        <span className="tk-sr">{`${meta.join(', ')}, scheduled to finish: ${finishInfo(state).text}`}</span>
      </li>
    )
  }

  return (
    <tr className={cls} onClick={(e) => {
        if ((e.target as HTMLElement).closest('button, input, label, a')) return
        press()
      }}>
      {selectMode ? <td className="tk-c-sel">{selectBox}</td> : null}
      <td className="tk-c-done">{doneBox}</td>
      <td className="tk-c-title">
        <button type="button" className="tk-title" onClick={press}>
          {task.title}
          <span className="tk-kind">{KIND_LABEL[task.kind]}</span>
        </button>
      </td>
      <td className="tk-c-prog">
        <span className="tk-bar" role="img" aria-label={`Logged ${fmtMin(loggedMin)} of ${fmtMin(estMin)}`}>
          <i style={{ width: `${pct}%` }} />
        </span>
        <span className="tk-muted">{fmtMin(loggedMin)}</span>
      </td>
      <td className="tk-c-num">{task.noPrep ? '–' : fmtMin(estMin)}</td>
      <td className="tk-c-date">{task.startOn ? fmtDate(task.startOn) : '–'}</td>
      <td className="tk-c-date">
        {dueText}
        {status && !done && !task.cut ? <Countdown minutes={status.minutesToDue} /> : null}
      </td>
      <td className="tk-c-fin">
        <FinishText state={state} />
      </td>
      <td className="tk-c-act">
        {putBack}
        <IconButton aria-label={`Open ${task.title}`} icon={<MoreHorizontal aria-hidden="true" />} onClick={press} />
      </td>
    </tr>
  )
}
