// Task editor sheet. Changes apply as you make them; every one can be undone from the toast or a button.
//   <TaskEditor taskId={id} onClose={() => ...} />   open when taskId matches a task
import { useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { dateOf, fmtDue, fmtMin, newId } from '../../engine/time'
import { useNow, useStore } from '../../store'
import { endTimerForChunks } from '../today/sessionTarget'
import {
  Button,
  ChipGroup,
  ConfirmDialog,
  DateInput,
  DateTimeInput,
  CheckCircle,
  IconButton,
  MinutesStepper,
  Select,
  Sheet,
  Stack,
  Text,
  TextInput,
  Toggle,
  useToast,
} from '../../ui'
import type { Chunk, Task, TaskKind } from '../../types'
import { classOptions } from '../courses/courseOptions'
import { PUT_BACK_PATCH, flagsOf, isNoPrep } from './noPrep'
import { isTaskDone, taskTotals } from './taskLogic'
import './tasks.css'

const KINDS: { value: TaskKind; label: string }[] = [
  { value: 'homework', label: 'Homework' },
  { value: 'project', label: 'Project' },
  { value: 'test', label: 'Test' },
]

export function TaskEditor({ taskId, onClose }: { taskId: string | undefined; onClose: () => void }) {
  const task = useStore((s) => (taskId ? s.state.tasks.find((t) => t.id === taskId) : undefined))
  if (!task) return null
  return <Editor key={task.id} task={task} onClose={onClose} />
}

function Editor({ task, onClose }: { task: Task; onClose: () => void }) {
  const today = dateOf(useNow())
  const courses = useStore((s) => s.state.courses)
  const act = useStore((s) => s.act)
  const toast = useToast()
  /** Minutes each tick in this editor session logged, so unticking removes only those. */
  const ticked = useRef(new Map<string, number>())
  const [title, setTitle] = useState(task.title)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const done = isTaskDone(task)
  const { estMin, loggedMin } = taskTotals(task)
  const patch = (p: Partial<Omit<Task, 'id' | 'chunks'>>) => act.updateTask({ id: task.id, patch: p })

  const resetDue = () => {
    const prev = task.due
    act.resetDue({ taskIds: [task.id] })
    toast.show('Finish-by date set back to the original', { action: { label: 'Undo', onClick: () => patch({ due: prev }) } })
  }

  const addChunk = () => act.addChunk({ taskId: task.id, chunk: { id: newId(), title: `Piece ${task.chunks.length + 1}`, estMin: 30, loggedMin: 0, done: false } })

  const removeChunk = (c: Chunk) => {
    const order = task.chunks.map((x) => x.id)
    act.deleteChunk({ taskId: task.id, chunkId: c.id })
    toast.show(`Removed ${c.title}`, {
      action: {
        label: 'Undo',
        onClick: () => {
          act.addChunk({ taskId: task.id, chunk: c })
          act.reorderChunks({ taskId: task.id, chunkIds: order })
        },
      },
    })
  }

  const move = (i: number, dir: -1 | 1) => {
    const ids = task.chunks.map((c) => c.id)
    const j = i + dir
    if (j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    act.reorderChunks({ taskId: task.id, chunkIds: ids })
  }

  const putBack = () => {
    const before = flagsOf(task)
    act.updateTask({ id: task.id, patch: PUT_BACK_PATCH })
    toast.show(`Put ${task.title} back in the plan`, { action: { label: 'Undo', onClick: () => act.updateTask({ id: task.id, patch: before }) } })
  }

  const doDelete = () => {
    const copy = task
    endTimerForChunks(task.chunks.map((c) => c.id))
    act.deleteTask({ id: task.id })
    setConfirmDelete(false)
    onClose()
    toast.show(`Deleted ${copy.title}`, { action: { label: 'Undo', onClick: () => {
            act.addTasks([copy])
            if (copy.maxPerDayMin === undefined) act.updateTask({ id: copy.id, patch: { maxPerDayMin: undefined } })
          },
        },
      })
  }

  return (
    <>
      <Sheet
        open
        onClose={onClose}
        title="Edit task"
        footer={
          <>
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                if (task.cut) {
                  putBack()
                  return
                }
                act.setTaskCut({ id: task.id, cut: true })
                toast.show(`Cut ${task.title}. It stays in your list.`, {
                  action: { label: 'Undo', onClick: () => act.setTaskCut({ id: task.id, cut: false }) },
                })
              }}
            >
              {task.cut ? 'Put back' : 'Cut from plan'}
            </Button>
            {done ? (
              <Button
                onClick={() => {
                  act.reopenTask({ taskId: task.id })
                  toast.show(`Reopened ${task.title}`)
                }}
              >
                Reopen
              </Button>
            ) : (
              <Button
                onClick={() => {
                  endTimerForChunks(task.chunks.map((c) => c.id))
                  const open = task.chunks.filter((c) => !c.done).map((c) => c.id)
                  act.finishTask({ taskId: task.id, date: today })
                  toast.show(`Marked ${task.title} finished`, {
                    action: { label: 'Undo', onClick: () => open.forEach((chunkId) => act.uncompleteChunk({ chunkId })) },
                  })
                }}
              >
                Whole task finished
              </Button>
            )}
          </>
        }
      >
        <Stack gap={5}>
          {isNoPrep(task) ? (
            <div className="tk-chunk-tools" role="note">
              <Text variant="small">No prep time. This is only a date reminder.</Text>
              <Button variant="secondary" size="tiny" onClick={putBack}>
                Give it study time
              </Button>
            </div>
          ) : null}
          <div className="tk-section">
            <TextInput
              label="Title"
              value={title}
              onChange={(v) => {
                setTitle(v)
                if (v.trim()) patch({ title: v })
              }}
              error={title.trim() ? undefined : 'A task needs a title.'}
            />
            <Select label="Class" value={task.courseId ?? ''} onChange={(v) => patch({ courseId: v || undefined })} options={classOptions(courses)} />
            <ChipGroup label="Kind" options={KINDS} value={task.kind} onChange={(k) => patch({ kind: k })} />
            <DateTimeInput label="Finish by" value={task.due} onChange={(v) => v && patch({ due: v })} />
            {task.due !== task.originalDue ? (
              <div className="tk-chunk-tools">
                <Text variant="small" muted>
                  Original date: {fmtDue(task.originalDue)}
                </Text>
                <Button variant="secondary" onClick={resetDue}>
                  Reset to original
                </Button>
              </div>
            ) : null}
            <DateInput label="Start on (optional)" hint="Nothing is planned before this day." value={task.startOn ?? ''} onChange={(v) => patch({ startOn: v || undefined })} />
            <Toggle
              label="No limit per day"
              hint="Turn off to cap how much of this is planned on one day."
              checked={task.maxPerDayMin === undefined}
              onChange={(on) => patch({ maxPerDayMin: on ? undefined : 60 })}
            />
            {task.maxPerDayMin !== undefined ? (
              <MinutesStepper label="Most per day" value={task.maxPerDayMin} step={15} min={15} onChange={(v) => patch({ maxPerDayMin: v })} />
            ) : null}
          </div>

          <div className="tk-section">
            <Text strong as="h3">
              Pieces
            </Text>
            <Text variant="small" muted aria-live="polite">
              {fmtMin(estMin)} estimated, {fmtMin(loggedMin)} logged
            </Text>
            {task.chunks.map((c, i) => (
              <div key={c.id} className={`tk-chunk${c.done ? ' tk-chunk--done' : ''}`}>
                <div className="tk-chunk-head">
                  <CheckCircle
                    checked={c.done}
                    label={c.done ? `Mark ${c.title} not done` : `Mark ${c.title} done`}
                    onChange={(next) => {
                      if (next) {
                        ticked.current.set(c.id, Math.max(0, c.estMin - c.loggedMin))
                        endTimerForChunks([c.id])
                        act.completeChunk({ chunkId: c.id, date: today })
                        return
                      }
                      const added = ticked.current.get(c.id)
                      const doneOn = c.doneOn
                      if (added !== undefined && doneOn) {
                        const dayTotal = useStore
                          .getState()
                          .state.workLog.filter((w) => w.chunkId === c.id && w.date === doneOn)
                          .reduce((sum, w) => sum + w.minutes, 0)
                        act.undoWork({ date: doneOn, chunkId: c.id })
                        if (dayTotal - added > 0) act.logChunkTime({ chunkId: c.id, minutes: dayTotal - added, date: doneOn })
                        ticked.current.delete(c.id)
                      } else {
                        act.uncompleteChunk({ chunkId: c.id })
                      }
                    }}
                  />
                  <TextInput
                    label={`Piece ${i + 1} title`}
                    value={c.title}
                    onChange={(v) => act.updateChunk({ taskId: task.id, chunkId: c.id, patch: { title: v } })}
                  />
                </div>
                <div className="tk-chunk-tools">
                  <MinutesStepper
                    label={`Piece ${i + 1} estimate`}
                    hideLabel
                    value={c.estMin}
                    step={5}
                    min={5}
                    onChange={(v) => act.updateChunk({ taskId: task.id, chunkId: c.id, patch: { estMin: v } })}
                  />
                  <div className="tk-chunk-btns">
                    <IconButton aria-label={`Move ${c.title} up`} icon={<ArrowUp aria-hidden="true" />} disabled={i === 0} onClick={() => move(i, -1)} />
                    <IconButton aria-label={`Move ${c.title} down`} icon={<ArrowDown aria-hidden="true" />} disabled={i === task.chunks.length - 1} onClick={() => move(i, 1)} />
                    <IconButton aria-label={`Remove ${c.title}`} icon={<Trash2 aria-hidden="true" />} disabled={task.chunks.length === 1} onClick={() => removeChunk(c)} />
                  </div>
                </div>
                <Text variant="small" muted>
                  {c.done ? 'Done. ' : ''}Logged {fmtMin(c.loggedMin)} of {fmtMin(c.estMin)}
                </Text>
              </div>
            ))}
            <div>
              <Button variant="secondary" size="tiny" icon={<Plus aria-hidden="true" />} onClick={addChunk}>
                Add a piece
              </Button>
            </div>
          </div>
        </Stack>
      </Sheet>
      <ConfirmDialog open={confirmDelete} title={`Delete ${task.title}?`} confirmLabel="Delete task" danger onConfirm={doDelete} onCancel={() => setConfirmDelete(false)}>
        This removes the task and its {task.chunks.length} {task.chunks.length === 1 ? 'piece' : 'pieces'} ({fmtMin(loggedMin)} logged so far) from your plan. You will get an Undo for a few seconds. To keep it in the list without planning it, use Cut from plan instead.
      </ConfirmDialog>
    </>
  )
}
