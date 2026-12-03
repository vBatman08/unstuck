// Guided finals-week flow: add one exam after another, see the running total, save them all.
//   <FinalsWeek onSaved={() => ...} />   (the caller navigates to /today after saving)
import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { buildFinalsWeek } from '../../engine/templates'
import type { FinalsExam } from '../../engine/templates'
import { at, addDays, dateOf, fmtDue, fmtMin } from '../../engine/time'
import { useNow, useStore } from '../../store'
import { Badge, Button, Card, DateTimeInput, IconButton, Select, Stack, Text, TextInput, useToast } from '../../ui'
import { classOptions } from '../courses/courseOptions'
import { ParamFields } from './ParamFields'
import { defaultParams, FINALS_TEMPLATE_IDS, previewTemplate, resolveDraft, templateById } from './templateLogic'
import type { ParamDraft } from './templateLogic'
import './templates.css'

interface Draft extends FinalsExam {
  key: number
  totalMin: number
}

export function FinalsWeek({ onSaved }: { onSaved: () => void }) {
  const today = dateOf(useNow())
  const courses = useStore((s) => s.state.courses)
  const act = useStore((s) => s.act)
  const toast = useToast()
  const [exams, setExams] = useState<Draft[]>([])
  const [courseId, setCourseId] = useState('')
  const [name, setName] = useState('')
  const [due, setDue] = useState(() => at(addDays(today, 1), '09:00'))
  const [templateId, setTemplateId] = useState<string>('exam')
  const [draft, setDraft] = useState<ParamDraft>(() => defaultParams(templateById('exam')!))
  const [tried, setTried] = useState(false)
  const [nextKey, setNextKey] = useState(1)

  const template = templateById(templateId)!
  const preview = previewTemplate(templateId, draft, today)
  const courseName = (id?: string) => courses.find((c) => c.id === id)

  const pickTemplate = (id: string) => {
    setTemplateId(id)
    setDraft(defaultParams(templateById(id)!))
  }

  const add = () => {
    if (!name.trim()) {
      setTried(true)
      return
    }
    const params = resolveDraft(template, draft)
    setExams((list) => [
      ...list,
      { key: nextKey, templateId, params, title: name.trim(), courseId: courseId || undefined, due, totalMin: preview?.totalMin ?? 0 },
    ])
    setNextKey((k) => k + 1)
    setName('')
    setTried(false)
  }

  const total = exams.reduce((s, e) => s + e.totalMin, 0)

  const saveAll = () => {
    const pending = name.trim()
      ? [{ templateId, params: resolveDraft(template, draft), title: name.trim(), courseId: courseId || undefined, due }]
      : []
    const tasks = buildFinalsWeek(
      [...exams.map(({ templateId: t, params, title, courseId: c, due: d }) => ({ templateId: t, params, title, courseId: c, due: d })), ...pending],
      today,
    )
    act.addTasks(tasks)
    toast.show(`Added ${tasks.length} ${tasks.length === 1 ? 'exam' : 'exams'}, ${fmtMin(total + (pending.length > 0 ? (preview?.totalMin ?? 0) : 0))} of prep`, {
      action: { label: 'Undo', onClick: () => tasks.forEach((t) => act.deleteTask({ id: t.id })) },
    })
    onSaved()
  }

  return (
    <Stack gap={5}>
      <Text muted>Add each exam below. Nothing is saved until you choose Save all.</Text>

      {exams.length > 0 ? (
        <Stack gap={3}>
          <ul className="tpl-exams" aria-label="Exams added so far">
            {exams.map((e) => {
              const c = courseName(e.courseId)
              return (
                <li key={e.key} className="tpl-exam">
                  <span className="tpl-exam-main">
                    <strong>{e.title}</strong>
                    <span className="tpl-exam-sub">
                      {fmtDue(e.due)} · {templateById(e.templateId)?.name} · {fmtMin(e.totalMin)}
                    </span>
                  </span>
                  {c ? <Badge course={c.color}>{c.name}</Badge> : null}
                  <IconButton aria-label={`Remove ${e.title}`} icon={<Trash2 aria-hidden="true" />} onClick={() => setExams((l) => l.filter((x) => x.key !== e.key))} />
                </li>
              )
            })}
          </ul>
          <Text strong aria-live="polite">
            {exams.length} {exams.length === 1 ? 'exam' : 'exams'}, {fmtMin(total)} of prep in total
          </Text>
        </Stack>
      ) : null}

      <Card>
        <Stack gap={4}>
          <Text strong as="h3">
            {exams.length === 0 ? 'First exam' : 'Next exam'}
          </Text>
          <Select label="Class" value={courseId} onChange={setCourseId} options={classOptions(courses)} />
          <TextInput label="Exam name" value={name} onChange={setName} placeholder="Calc final" error={tried && !name.trim() ? 'Give the exam a name.' : undefined} />
          <DateTimeInput label="Exam date and time" value={due} onChange={(v) => v && setDue(v)} />
          <Select
            label="How to prepare"
            value={templateId}
            onChange={pickTemplate}
            options={FINALS_TEMPLATE_IDS.map((id) => ({ value: id, label: templateById(id)!.name }))}
          />
          <ParamFields template={template} draft={draft} onChange={(k, v) => setDraft((d) => ({ ...d, [k]: v }))} />
          {preview ? (
            <Text variant="small" muted aria-live="polite">
              This exam adds {fmtMin(preview.totalMin)} across {preview.chunks.length} pieces.
            </Text>
          ) : null}
          <Button variant="secondary" icon={<Plus aria-hidden="true" />} onClick={add}>
            Add this exam to the list
          </Button>
        </Stack>
      </Card>

      <div className="tk-sticky-actions">
        <Button onClick={saveAll} disabled={exams.length === 0 && !name.trim()} fullWidth>
          {exams.length === 0 && !name.trim() ? 'Save all (add an exam first)' : `Save all ${exams.length + (name.trim() ? 1 : 0)} ${exams.length + (name.trim() ? 1 : 0) === 1 ? 'exam' : 'exams'}`}
        </Button>
      </div>
    </Stack>
  )
}
