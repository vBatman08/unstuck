// "Add it myself": title, class, kind, finish by, estimate, editable preview of the pieces.
//   <ManualAdd onSaved={() => close()} />
import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react'
import { chunksForEstimate, defaultEstimate } from '../../engine/bulk'
import { dateOf, fmtMin, newId } from '../../engine/time'
import { useNow, useStore } from '../../store'
import { Button, ChipGroup, DateTimeInput, IconButton, MinutesStepper, Select, Stack, Text, TextInput, useToast } from '../../ui'
import type { Chunk, Task, TaskKind } from '../../types'
import { classOptions } from '../courses/courseOptions'
import { defaultDue, moveItem } from './taskLogic'
import './tasks.css'

const KINDS: { value: TaskKind; label: string }[] = [
  { value: 'homework', label: 'Homework' },
  { value: 'project', label: 'Project' },
  { value: 'test', label: 'Test' },
]

const TITLE_ID = 'tk-manual-title'

export function ManualAdd({ onSaved }: { onSaved: () => void }) {
  const today = dateOf(useNow())
  const courses = useStore((s) => s.state.courses)
  const act = useStore((s) => s.act)
  const toast = useToast()
  const [title, setTitle] = useState('')
  const [courseId, setCourseId] = useState('')
  const [kind, setKind] = useState<TaskKind>('homework')
  const [due, setDue] = useState(() => defaultDue(today))
  const [est, setEst] = useState(() => defaultEstimate('homework'))
  const [chunks, setChunks] = useState<Chunk[]>(() => chunksForEstimate('Task', 'homework', defaultEstimate('homework')))
  const [edited, setEdited] = useState(false)
  const [tried, setTried] = useState(false)

  // Regenerate the pieces when the inputs change, unless the user has edited them by hand.
  useEffect(() => {
    if (edited) return
    setChunks(chunksForEstimate(title.trim() || 'Task', kind, est))
  }, [title, kind, est, edited])

  const total = chunks.reduce((s, c) => s + c.estMin, 0)
  const edit = (fn: (l: Chunk[]) => Chunk[]) => {
    setEdited(true)
    setChunks(fn)
  }

  const pickKind = (k: TaskKind) => {
    setKind(k)
    setEst(defaultEstimate(k))
    setEdited(false)
  }

  const save = () => {
    if (!title.trim()) {
      setTried(true)
      document.getElementById(TITLE_ID)?.focus()
      return
    }
    const task: Task = {
      id: newId(),
      title: title.trim(),
      courseId: courseId || undefined,
      kind,
      due,
      originalDue: due,
      chunks,
      source: { type: 'manual' },
      createdOn: today,
    }
    act.addTasks([task])
    toast.show(`Added ${task.title}, ${fmtMin(total)}`, { action: { label: 'Undo', onClick: () => act.deleteTask({ id: task.id }) } })
    onSaved()
  }

  return (
    <Stack gap={4}>
      <TextInput id={TITLE_ID} label="Title" value={title} onChange={setTitle} placeholder="Econ chapter 4 questions" error={tried && !title.trim() ? 'Give it a title.' : undefined} />
      <Select label="Class" value={courseId} onChange={setCourseId} options={classOptions(courses)} />
      <ChipGroup label="Kind" options={KINDS} value={kind} onChange={pickKind} />
      <DateTimeInput label="Finish by" value={due} onChange={(v) => v && setDue(v)} />
      <MinutesStepper
        label="Estimate"
        value={est}
        step={15}
        min={15}
        onChange={(v) => {
          setEst(v)
          setEdited(false)
        }}
      />
      <Stack gap={2}>
        <Text strong>Pieces ({fmtMin(total)} in total)</Text>
        <Text variant="small" muted>
          You can rename, resize or remove any piece before saving.
        </Text>
        {chunks.map((c, i) => (
          <div className="tk-chunk" key={c.id}>
            <TextInput label={`Piece ${i + 1} title`} value={c.title} onChange={(v) => edit((l) => l.map((x) => (x.id === c.id ? { ...x, title: v } : x)))} />
            <div className="tk-chunk-tools">
              <MinutesStepper label={`Piece ${i + 1} estimate`} hideLabel value={c.estMin} step={5} min={5} onChange={(v) => edit((l) => l.map((x) => (x.id === c.id ? { ...x, estMin: v } : x)))} />
              <div className="tk-chunk-btns">
                <IconButton aria-label={`Move piece ${i + 1} up`} icon={<ArrowUp aria-hidden="true" />} disabled={i === 0} onClick={() => edit((l) => moveItem(l, i, -1))} />
                <IconButton aria-label={`Move piece ${i + 1} down`} icon={<ArrowDown aria-hidden="true" />} disabled={i === chunks.length - 1} onClick={() => edit((l) => moveItem(l, i, 1))} />
                <IconButton aria-label={`Remove piece ${i + 1}`} icon={<Trash2 aria-hidden="true" />} disabled={chunks.length === 1} onClick={() => edit((l) => l.filter((x) => x.id !== c.id))} />
              </div>
            </div>
          </div>
        ))}
        <div className="tk-tools">
          <Button variant="secondary" size="tiny" icon={<Plus aria-hidden="true" />} onClick={() => edit((l) => [...l, { id: newId(), title: `Piece ${l.length + 1}`, estMin: 30, loggedMin: 0, done: false }])}>
            Add a piece
          </Button>
          {edited ? (
            <Button variant="ghost" onClick={() => setEdited(false)}>
              Split the estimate again
            </Button>
          ) : null}
        </div>
      </Stack>
      <div className="tk-sticky-actions">
        <Button onClick={save} fullWidth>
          Add to my tasks
        </Button>
      </div>
    </Stack>
  )
}
