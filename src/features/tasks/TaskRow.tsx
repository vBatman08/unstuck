// One task in the Tasks list.
//   <TaskRow task={t} course={c} status={schedule.tasks[t.id]} selectMode selected onSelect={...} onOpen={...} onPutBack={...} />
import type { CSSProperties } from 'react'
import { CircleAlert, CircleCheck, Scissors, TriangleAlert } from 'lucide-react'
import { fmtDate, fmtDue, fmtMin } from '../../engine/time'
import { Badge, Button, Countdown, ProgressBar } from '../../ui'
import type { Course, Task, TaskStatus } from '../../types'
import { KIND_LABEL, rowState, taskTotals } from './taskLogic'
import './tasks.css'

export interface TaskRowProps {
  task: Task
  course?: Course
  status?: TaskStatus
  selectMode?: boolean
  selected?: boolean
  onSelect?: (selected: boolean) => void
  onOpen: () => void
  onPutBack?: () => void
}

export function TaskRow({ task, course, status, selectMode, selected, onSelect, onOpen, onPutBack }: TaskRowProps) {
  const state = rowState(task, status)
  const { estMin, loggedMin } = taskTotals(task)
  const style = course ? ({ '--row-accent': `var(--course-${((course.color % 8) + 8) % 8})` } as CSSProperties) : undefined
  const main = (
    <>
      <span className="tk-row-title">
        {task.title}
        <Badge>{KIND_LABEL[task.kind]}</Badge>
      </span>
      <ProgressBar label="Logged" value={loggedMin} max={Math.max(estMin, 1)} valueText={`${fmtMin(loggedMin)} / ${fmtMin(estMin)}`} tone={state.kind === 'done' ? 'ahead' : 'accent'} />
      <span className="tk-row-line">
        <span>Finish by {fmtDue(task.due)}</span>
        {state.kind === 'active' && status ? <Countdown minutes={status.minutesToDue} /> : null}
      </span>
      <span className="tk-row-line">
        {state.kind === 'cut' ? (
          <span className="tk-flag">
            <Scissors aria-hidden="true" /> Cut from the plan
          </span>
        ) : state.kind === 'done' ? (
          <span className="tk-flag">
            <CircleCheck aria-hidden="true" /> Finished
          </span>
        ) : state.kind === 'passed' ? (
          <span className="tk-flag">Passed</span>
        ) : (
          <>
            {state.finishDate ? <span>Scheduled to finish {fmtDate(state.finishDate)}</span> : null}
            {state.late ? (
              <span className="tk-flag tk-flag--late">
                <TriangleAlert aria-hidden="true" />
                {state.overdue ? 'Overdue' : 'Late'}
                {state.lateMin > 0 ? `: ${fmtMin(state.lateMin)} after the deadline` : ''}
              </span>
            ) : null}
            {state.noTime ? (
              <span className="tk-flag tk-flag--late">
                <CircleAlert aria-hidden="true" />
                No time{state.unplacedMin > 0 ? `: ${fmtMin(state.unplacedMin)} unplaced` : ''}
              </span>
            ) : null}
            {!state.finishDate && !state.late && !state.noTime ? <span>Nothing left to schedule</span> : null}
          </>
        )}
      </span>
    </>
  )

  return (
    <li className={`tk-row${task.cut ? ' tk-row--cut' : ''}${selected ? ' tk-row--selected' : ''}`} style={style}>
      {selectMode ? (
        <label className="tk-row-select">
          <input type="checkbox" checked={!!selected} onChange={(e) => onSelect?.(e.target.checked)} aria-label={`Select ${task.title}`} />
        </label>
      ) : null}
      <button type="button" className="tk-row-main" onClick={selectMode ? () => onSelect?.(!selected) : onOpen}>
        {main}
      </button>
      {task.cut && onPutBack && !selectMode ? (
        <span className="tk-row-side">
          <Button variant="secondary" onClick={onPutBack} aria-label={`Put back ${task.title}`}>
            Put back
          </Button>
        </span>
      ) : null}
    </li>
  )
}
