// Classes: colour, name, daily homework minutes and weekdays. Add, edit, delete (with confirm and Undo).
//   import CourseManager from 'src/features/courses/CourseManager'  (named export also available)
//   <CourseManager />   no props; renders inline, its editor opens in a Sheet.
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { Check, Eraser, Pencil, Plus, Scissors } from 'lucide-react'
import { fmtMin, newId } from '../../engine/time'
import { useStore } from '../../store'
import { Button, ChipGroup, ConfirmDialog, EmptyState, IconButton, MinutesStepper, Sheet, Stack, Text, Tag, TextInput, useToast } from '../../ui'
import type { Course } from '../../types'
import { describeDays } from '../tasks/taskLogic'
import { titlesToTidy } from '../import/tidyTitle'
import { namesToShorten } from './nickname'
import { RulesSection } from './RulesSection'
import './courses.css'

const DAY_CHIPS = [
  { value: '1', label: 'Mon' },
  { value: '2', label: 'Tue' },
  { value: '3', label: 'Wed' },
  { value: '4', label: 'Thu' },
  { value: '5', label: 'Fri' },
  { value: '6', label: 'Sat' },
  { value: '0', label: 'Sun' },
]

const COLOURS = [0, 1, 2, 3, 4, 5, 6, 7]

function summary(c: Course): string {
  if (c.dailyHomeworkMin <= 0 || c.homeworkDays.length === 0) return 'No daily homework'
  return `${fmtMin(c.dailyHomeworkMin)} homework on ${describeDays(c.homeworkDays)}`
}

export function Swatch({ color }: { color: number }) {
  return <span className="cm-swatch" style={{ '--sw': `var(--course-${((color % 8) + 8) % 8})` } as CSSProperties} aria-hidden="true" />
}

export function CourseManager() {
  const courses = useStore((s) => s.state.courses)
  const tasks = useStore((s) => s.state.tasks)
  const act = useStore((s) => s.act)
  const toast = useToast()
  const [editing, setEditing] = useState<Course | 'new' | undefined>()
  const [name, setName] = useState('')
  const [color, setColor] = useState(0)
  const [minutes, setMinutes] = useState(0)
  const [days, setDays] = useState<string[]>(['1', '2', '3', '4', '5'])
  const [tried, setTried] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const openNew = () => {
    const used = new Set(courses.map((c) => c.color))
    setName('')
    setColor(COLOURS.find((i) => !used.has(i)) ?? courses.length % 8)
    setMinutes(0)
    setDays(['1', '2', '3', '4', '5'])
    setTried(false)
    setEditing('new')
  }
  const openEdit = (c: Course) => {
    setName(c.name)
    setColor(c.color)
    setMinutes(c.dailyHomeworkMin)
    setDays(c.homeworkDays.map(String))
    setTried(false)
    setEditing(c)
  }
  const close = () => {
    setEditing(undefined)
    setConfirmDelete(false)
  }

  const save = () => {
    if (!name.trim()) {
      setTried(true)
      return
    }
    const fields = { name: name.trim(), color, dailyHomeworkMin: minutes, homeworkDays: days.map(Number) }
    if (editing === 'new') {
      act.addCourse({ id: newId(), ...fields })
      toast.show(`Added ${fields.name}`)
    } else if (editing) {
      const prev = editing
      act.updateCourse({ id: prev.id, patch: fields })
      toast.show(`Saved ${fields.name}`, {
        action: { label: 'Undo', onClick: () => act.updateCourse({ id: prev.id, patch: { name: prev.name, color: prev.color, dailyHomeworkMin: prev.dailyHomeworkMin, homeworkDays: prev.homeworkDays } }) },
      })
    }
    close()
  }

  const doDelete = () => {
    if (!editing || editing === 'new') return
    const course = useStore.getState().state.courses.find((c) => c.id === editing.id) ?? editing
    const affected = tasks.filter((t) => t.courseId === course.id).map((t) => t.id)
    act.deleteCourse({ id: course.id })
    toast.show(`Deleted ${course.name}. Its tasks stay without a class.`, {
      action: {
        label: 'Undo',
        onClick: () => {
          act.addCourse(course)
          affected.forEach((id) => act.updateTask({ id, patch: { courseId: course.id } }))
        },
      },
    })
    close()
  }

  const toShorten = namesToShorten(courses)
  const shorten = () => {
    const changes = toShorten
    if (changes.length === 0) return
    for (const c of changes) act.updateCourse({ id: c.id, patch: { name: c.to, importNames: c.importNames } })
    toast.show(`Shortened ${changes.length} class ${changes.length === 1 ? 'name' : 'names'}.`, {
      action: {
        label: 'Undo',
        onClick: () => {
          for (const c of changes) act.updateCourse({ id: c.id, patch: { name: c.from, importNames: c.prevImportNames } })
        },
      },
    })
  }

  const toTidy = titlesToTidy(tasks, courses)
  const tidy = () => {
    const changes = toTidy
    if (changes.length === 0) return
    for (const c of changes) {
      act.updateTask({ id: c.id, patch: { title: c.to } })
      for (const chunkId of c.chunkIds) act.updateChunk({ taskId: c.id, chunkId, patch: { title: c.to } })
    }
    toast.show(`Cleaned up ${changes.length} assignment ${changes.length === 1 ? 'name' : 'names'}.`, {
      action: {
        label: 'Undo',
        onClick: () => {
          const live = useStore.getState().state.tasks
          for (const c of changes) {
            const t = live.find((x) => x.id === c.id)
            if (!t) continue
            if (t.title === c.to) act.updateTask({ id: c.id, patch: { title: c.from } })
            for (const chunkId of c.chunkIds) {
              if (t.chunks.find((k) => k.id === chunkId)?.title === c.to) act.updateChunk({ taskId: c.id, chunkId, patch: { title: c.from } })
            }
          }
        },
      },
    })
  }

  const liveEditing = editing && editing !== 'new' ? courses.find((c) => c.id === editing.id) : undefined
  const count = editing && editing !== 'new' ? tasks.filter((t) => t.courseId === editing.id).length : 0

  return (
    <Stack gap={4}>
      {courses.length === 0 ? (
        <EmptyState title="Add your first class" action={<Button icon={<Plus aria-hidden="true" />} onClick={openNew}>Add a class</Button>}>
          Classes group your work and set daily homework time.
        </EmptyState>
      ) : (
        <>
          {toShorten.length > 0 || toTidy.length > 0 ? (
            <div className="cm-tools">
              {toShorten.length > 0 ? (
                <Button variant="secondary" size="tiny" icon={<Scissors aria-hidden="true" />} onClick={shorten}>
                  Shorten long names
                </Button>
              ) : null}
              {toTidy.length > 0 ? (
                <Button variant="secondary" size="tiny" icon={<Eraser aria-hidden="true" />} onClick={tidy}>
                  Remove class names from {toTidy.length} assignment {toTidy.length === 1 ? 'name' : 'names'}
                </Button>
              ) : null}
            </div>
          ) : null}
          <ul className="cm-list" aria-label="Classes">
            {courses.map((c) => (
              <li key={c.id}>
                <div className="cm-row">
                  <button type="button" className="cm-name" aria-label={`Edit ${c.name}`} onClick={() => openEdit(c)}>
                    <Tag color={c.color}>{c.name}</Tag>
                  </button>
                  <Text variant="small" muted className="cm-main">
                    {summary(c)}
                  </Text>
                  <IconButton aria-label={`Edit ${c.name}`} icon={<Pencil aria-hidden="true" />} onClick={() => openEdit(c)} />
                </div>
              </li>
            ))}
          </ul>
          <div>
            <Button variant="secondary" size="tiny" icon={<Plus aria-hidden="true" />} onClick={openNew}>
              Add a class
            </Button>
          </div>
        </>
      )}

      <Sheet
        open={editing !== undefined}
        onClose={close}
        title={editing === 'new' ? 'Add a class' : 'Edit class'}
        footer={
          <>
            {editing && editing !== 'new' ? (
              <Button variant="danger" onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            ) : null}
            <Button onClick={save}>Save class</Button>
          </>
        }
      >
        <Stack gap={4}>
          <TextInput label="Class name" value={name} onChange={setName} placeholder="Econ 101" error={tried && !name.trim() ? 'Give the class a name.' : undefined} />
          <fieldset className="cm-colours">
            <legend>Colour</legend>
            {COLOURS.map((i) => (
              <button
                key={i}
                type="button"
                className="cm-colour"
                style={{ '--sw': `var(--course-${i})` } as CSSProperties}
                aria-label={`Colour ${i + 1}`}
                aria-pressed={color === i}
                onClick={() => setColor(i)}
              >
                {color === i ? <Check aria-hidden="true" /> : null}
              </button>
            ))}
          </fieldset>
          <MinutesStepper label="Daily homework (0 = none)" value={minutes} step={5} min={0} max={240} onChange={setMinutes} />
          <ChipGroup label="Homework days" multiple options={DAY_CHIPS} value={days} onChange={setDays} />
          {liveEditing ? <RulesSection course={liveEditing} /> : null}
        </Stack>
      </Sheet>
      <ConfirmDialog
        open={confirmDelete}
        title={editing && editing !== 'new' ? `Delete ${editing.name}?` : 'Delete class?'}
        confirmLabel="Delete class"
        danger
        onConfirm={doDelete}
        onCancel={() => setConfirmDelete(false)}
      >
        {count > 0 ? `Its ${count} ${count === 1 ? 'task stays' : 'tasks stay'} in your list without a class. ` : ''}
        Daily homework for this class stops being planned. You will get an Undo for a few seconds.
      </ConfirmDialog>
    </Stack>
  )
}

export default CourseManager
