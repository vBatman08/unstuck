// All tasks view: all work grouped by class, add work, bulk due dates, cut list, classes.
//   <TasksView />   no props; no page header (the main page has it).
// Route query on 'tasks': ?add=1 opens the add sheet, ?open=<taskId> the task editor, ?cut=1 the cut list.
import { useMemo, useState } from 'react'
import { fmtMin, dateOf } from '../../engine/time'
import { navigate, useRouteQuery } from '../../lib/router'
import { useNow, useSchedule, useStore } from '../../store'
import { endTimerForChunks } from '../today/sessionTarget'
import { Button, ChipGroup, EmptyState, Tag, Text, useIsNarrow, useToast } from '../../ui'
import type { Course } from '../../types'
import { CourseManager } from '../courses/CourseManager'
import { AddWorkSheet } from './AddWork'
import { BulkBar, BulkDates } from './BulkDates'
import { CutList } from './CutList'
import { TaskEditor } from './TaskEditor'
import { TaskRow } from './TaskRow'
import { PUT_BACK_PATCH, flagsOf } from './noPrep'
import { FILTER_OPTIONS, describeDays, groupTasks, matchesFilter } from './taskLogic'
import type { TaskFilter } from './taskLogic'
import './tasks.css'

function homeworkSummary(c: Course): string | undefined {
  if (c.dailyHomeworkMin <= 0 || c.homeworkDays.length === 0) return undefined
  return `${fmtMin(c.dailyHomeworkMin)} homework on ${describeDays(c.homeworkDays)}`
}

export function TasksView() {
  const query = useRouteQuery()
  const tasks = useStore((s) => s.state.tasks)
  const courses = useStore((s) => s.state.courses)
  const act = useStore((s) => s.act)
  const schedule = useSchedule()
  const toast = useToast()
  const now = useNow()
  const today = dateOf(now)
  const narrow = useIsNarrow()
  const [filter, setFilter] = useState<TaskFilter>('all')
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [bulkOpen, setBulkOpen] = useState(false)
  const [showClasses, setShowClasses] = useState(false)

  const addOpen = query.get('add') === '1'
  const openId = query.get('open') ?? undefined
  const cutMode = query.get('cut') === '1'

  const visible = useMemo(() => tasks.filter((t) => matchesFilter(t, filter, now)), [tasks, filter, now])
  const groups = useMemo(() => groupTasks(visible, courses), [visible, courses])
  const selectedTasks = tasks.filter((t) => selected.includes(t.id))

  const toggle = (id: string, on: boolean) => setSelected((s) => (on ? [...new Set([...s, id])] : s.filter((x) => x !== id)))
  const endSelect = () => {
    setSelectMode(false)
    setSelected([])
  }
  const closeRoute = () => navigate('/tasks')

  if (cutMode) return <CutList />

  if (showClasses) {
    return (
      <div className="tk-view">
        <div className="tk-top">
          <Button variant="secondary" size="tiny" onClick={() => setShowClasses(false)}>
            Back to tasks
          </Button>
          <h2 className="tk-h">Classes</h2>
        </div>
        <Text variant="small" muted>
          Colour, daily homework time and which days it applies.
        </Text>
        <CourseManager />
      </div>
    )
  }

  const addButton = <Button onClick={() => navigate('/tasks?add=1')}>Add work</Button>

  const finish = (t: (typeof tasks)[number], done: boolean) => {
    if (done) {
      endTimerForChunks(t.chunks.map((c) => c.id))
      const open = t.chunks.filter((c) => !c.done).map((c) => c.id)
      act.finishTask({ taskId: t.id, date: today })
      toast.show(`Marked ${t.title} finished`, { action: { label: 'Undo', onClick: () => open.forEach((chunkId) => act.uncompleteChunk({ chunkId })) } })
    } else {
      act.reopenTask({ taskId: t.id })
      toast.show(`Reopened ${t.title}`)
    }
  }

  return (
    <div className="tk-view">
      <div className="tk-top">
        {addButton}
        <Button variant="ghost" size="tiny" onClick={() => setShowClasses(true)}>
          Classes
        </Button>
        {tasks.length > 0 ? (
          <>
            <Button variant="ghost" size="tiny" aria-pressed={selectMode} onClick={() => (selectMode ? endSelect() : setSelectMode(true))}>
              {selectMode ? 'Stop selecting' : 'Select'}
            </Button>
            <Button variant="ghost" size="tiny" onClick={() => navigate('/tasks?cut=1')}>
              What could go
            </Button>
          </>
        ) : null}
      </div>

      {tasks.length === 0 ? (
        <EmptyState title="Add your first piece of work." action={addButton}>
          Pick a template or type it in. Unstuck finds the time for it.
        </EmptyState>
      ) : (
        <>
          <ChipGroup
            label="Show"
            options={FILTER_OPTIONS}
            value={filter}
            onChange={(f) => {
              setFilter(f)
              setSelected([])
            }}
          />

          {groups.length === 0 ? (
            <Text muted className="tk-empty">
              {filter === 'done' ? 'Nothing is finished yet.' : 'No tasks match this filter.'}
            </Text>
          ) : null}

          {groups.map((g) => {
            const hw = g.course ? homeworkSummary(g.course) : undefined
            const ids = g.tasks.map((t) => t.id)
            const allIn = ids.every((id) => selected.includes(id))
            const active = g.tasks.filter((t) => !t.cut)
            const cut = g.tasks.filter((t) => t.cut)
            const rows = [...active, ...cut]
            const row = (t: (typeof tasks)[number]) => (
              <TaskRow
                key={t.id}
                task={t}
                course={g.course}
                status={schedule.tasks[t.id]}
                narrow={narrow}
                selectMode={selectMode}
                selected={selected.includes(t.id)}
                onSelect={(on) => toggle(t.id, on)}
                onOpen={() => navigate(`/tasks?open=${t.id}`)}
                onToggleDone={(d) => finish(t, d)}
                onPutBack={() => {
                  const before = flagsOf(t)
                  act.updateTask({ id: t.id, patch: PUT_BACK_PATCH })
                  toast.show(`Put ${t.title} back in the plan`, { action: { label: 'Undo', onClick: () => act.updateTask({ id: t.id, patch: before }) } })
                }}
              />
            )
            return (
              <section className="card tk-card" key={g.course?.id ?? 'none'} aria-label={g.course?.name ?? 'No class'}>
                <div className="tk-card-head">
                  <h3>{g.course ? <Tag color={g.course.color}>{g.course.name}</Tag> : 'No class'}</h3>
                  {hw ? <span className="tk-muted">{hw}</span> : null}
                  {selectMode ? (
                    <Button variant="ghost" size="tiny" onClick={() => setSelected((s) => (allIn ? s.filter((x) => !ids.includes(x)) : [...new Set([...s, ...ids])]))}>
                      {allIn ? 'Clear this class' : g.course ? 'Select all in this class' : 'Select all here'}
                    </Button>
                  ) : null}
                </div>
                {narrow ? (
                  <ul className="tk-list">{rows.map(row)}</ul>
                ) : (
                  <div className="tk-scroll">
                    <table className="tk-table">
                      <thead>
                        <tr>
                          {selectMode ? <th className="tk-c-sel"><span className="tk-sr">Select</span></th> : null}
                          <th className="tk-c-done"><span className="tk-sr">Finished</span></th>
                          <th>Task</th>
                          <th>Progress</th>
                          <th>Estimate</th>
                          <th>Start</th>
                          <th>Finish by</th>
                          <th>Scheduled to finish</th>
                          <th className="tk-c-act"><span className="tk-sr">Open</span></th>
                        </tr>
                      </thead>
                      <tbody>{rows.map(row)}</tbody>
                    </table>
                  </div>
                )}
              </section>
            )
          })}

          {selectMode ? <BulkBar count={selectedTasks.length} onChangeDates={() => setBulkOpen(true)} onDone={endSelect} /> : null}
        </>
      )}

      <BulkDates open={bulkOpen} tasks={selectedTasks} onClose={() => setBulkOpen(false)} />
      <AddWorkSheet open={addOpen} onClose={closeRoute} />
      <TaskEditor taskId={openId} onClose={closeRoute} />
    </div>
  )
}
