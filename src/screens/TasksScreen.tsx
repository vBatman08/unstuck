// Tasks: all work grouped by class, add work, bulk due dates, cut list, classes.
// Route query: ?add=1 opens the add sheet, ?open=<taskId> the task editor, ?cut=1 cut-list mode.
import { useMemo, useState } from 'react'
import { ArrowLeft, ListChecks, Plus } from 'lucide-react'
import { describeDays } from '../features/tasks/taskLogic'
import { AddWorkSheet } from '../features/tasks/AddWork'
import { BulkBar, BulkDates } from '../features/tasks/BulkDates'
import { CutList } from '../features/tasks/CutList'
import { TaskEditor } from '../features/tasks/TaskEditor'
import { TaskRow } from '../features/tasks/TaskRow'
import { FILTER_OPTIONS, groupTasks, matchesFilter } from '../features/tasks/taskLogic'
import type { TaskFilter } from '../features/tasks/taskLogic'
import '../features/tasks/tasks.css'
import { CourseManager } from '../features/courses/CourseManager'
import { fmtMin } from '../engine/time'
import { navigate, useRouteQuery } from '../lib/router'
import { useSchedule, useStore } from '../store'
import { Badge, Button, ChipGroup, EmptyState, IconButton, PageHeader, Text, useToast } from '../ui'
import type { Course } from '../types'

function homeworkSummary(c: Course): string | undefined {
  if (c.dailyHomeworkMin <= 0 || c.homeworkDays.length === 0) return undefined
  return `${fmtMin(c.dailyHomeworkMin)} homework on ${describeDays(c.homeworkDays)}`
}

export default function TasksScreen() {
  const query = useRouteQuery()
  const tasks = useStore((s) => s.state.tasks)
  const courses = useStore((s) => s.state.courses)
  const act = useStore((s) => s.act)
  const schedule = useSchedule()
  const toast = useToast()
  const [filter, setFilter] = useState<TaskFilter>('all')
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [bulkOpen, setBulkOpen] = useState(false)
  const [showClasses, setShowClasses] = useState(false)

  const addOpen = query.get('add') === '1'
  const openId = query.get('open') ?? undefined
  const cutMode = query.get('cut') === '1'

  const visible = useMemo(() => tasks.filter((t) => matchesFilter(t, filter)), [tasks, filter])
  const groups = useMemo(() => groupTasks(visible, courses), [visible, courses])
  const selectedTasks = tasks.filter((t) => selected.includes(t.id))

  const toggle = (id: string, on: boolean) => setSelected((s) => (on ? [...new Set([...s, id])] : s.filter((x) => x !== id)))
  const endSelect = () => {
    setSelectMode(false)
    setSelected([])
  }
  const closeRoute = () => navigate('/tasks')

  if (cutMode) {
    return <CutList />
  }

  if (showClasses) {
    return (
      <>
        <PageHeader
          title="Classes"
          subtitle="Colour, daily homework time and which days it applies."
          actions={<IconButton aria-label="Back to tasks" icon={<ArrowLeft aria-hidden="true" />} onClick={() => setShowClasses(false)} />}
        />
        <CourseManager />
      </>
    )
  }

  const addButton = (
    <Button icon={<Plus aria-hidden="true" />} onClick={() => navigate('/tasks?add=1')}>
      Add work
    </Button>
  )

  return (
    <>
      <PageHeader title="Tasks" actions={tasks.length > 0 ? addButton : undefined} />

      <div className="tk-tools">
        <Button variant="ghost" onClick={() => setShowClasses(true)}>
          Classes
        </Button>
        {tasks.length > 0 ? (
          <>
            <Button variant="ghost" onClick={() => (selectMode ? endSelect() : setSelectMode(true))}>
              {selectMode ? 'Stop selecting' : 'Select'}
            </Button>
            <Button variant="ghost" onClick={() => navigate('/tasks?cut=1')}>
              What could go
            </Button>
          </>
        ) : null}
      </div>

      {tasks.length === 0 ? (
        <EmptyState icon={<ListChecks width="100%" height="100%" />} title="Add your first piece of work." action={addButton}>
          Pick a template or type it in. Unstuck finds the time for it.
        </EmptyState>
      ) : (
        <>
          <ChipGroup label="Show" options={FILTER_OPTIONS} value={filter} onChange={(f) => {
              setFilter(f)
              setSelected([])
            }} />

          {groups.length === 0 ? (
            <Text muted className="tk-group">
              {filter === 'done' ? 'Nothing is finished yet.' : 'No tasks match this filter.'}
            </Text>
          ) : null}

          {groups.map((g) => {
            const hw = g.course ? homeworkSummary(g.course) : undefined
            const ids = g.tasks.map((t) => t.id)
            const allIn = ids.every((id) => selected.includes(id))
            return (
              <section className="tk-group" key={g.course?.id ?? 'none'} aria-label={g.course?.name ?? 'No class'}>
                <div className="tk-group-head">
                  {g.course ? <Badge course={g.course.color}>{g.course.name}</Badge> : null}
                  <h2>{g.course?.name ?? 'No class'}</h2>
                  {hw ? <span className="tk-group-sub">{hw}</span> : null}
                  {selectMode ? (
                    <Button variant="ghost" onClick={() => setSelected((s) => (allIn ? s.filter((x) => !ids.includes(x)) : [...new Set([...s, ...ids])]))}>
                      {allIn ? 'Clear this class' : g.course ? 'Select all in this class' : 'Select all here'}
                    </Button>
                  ) : null}
                </div>
                <ul className="tk-list">
                  {g.tasks.map((t) => (
                    <TaskRow
                      key={t.id}
                      task={t}
                      course={g.course}
                      status={schedule.tasks[t.id]}
                      selectMode={selectMode}
                      selected={selected.includes(t.id)}
                      onSelect={(on) => toggle(t.id, on)}
                      onOpen={() => navigate(`/tasks?open=${t.id}`)}
                      onPutBack={() => {
                        act.setTaskCut({ id: t.id, cut: false })
                        toast.show(`Put ${t.title} back in the plan`, { action: { label: 'Undo', onClick: () => act.setTaskCut({ id: t.id, cut: true }) } })
                      }}
                    />
                  ))}
                </ul>
              </section>
            )
          })}

          {selectMode ? <BulkBar count={selectedTasks.length} onChangeDates={() => setBulkOpen(true)} onDone={endSelect} /> : null}
        </>
      )}

      <BulkDates open={bulkOpen} tasks={selectedTasks} onClose={() => setBulkOpen(false)} />
      <AddWorkSheet open={addOpen} onClose={closeRoute} />
      <TaskEditor taskId={openId} onClose={closeRoute} />
    </>
  )
}
