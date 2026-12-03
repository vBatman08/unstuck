// One template: params form, title, class, finish by, live preview, save.
//   <TemplateForm templateId="essay" onSaved={() => close()} />
import { useMemo, useState } from 'react'
import { buildFromTemplate } from '../../engine/templates'
import { dateOf } from '../../engine/time'
import { useNow, useStore } from '../../store'
import { Button, DateTimeInput, Select, Stack, TextInput, useToast } from '../../ui'
import { classOptions } from '../courses/courseOptions'
import { defaultDue } from '../tasks/taskLogic'
import { ParamFields } from './ParamFields'
import { defaultParams, previewTemplate, resolveDraft, templateById } from './templateLogic'
import type { ParamDraft } from './templateLogic'
import { TemplatePreviewCard } from './TemplatePreview'

export function TemplateForm({ templateId, onSaved }: { templateId: string; onSaved: () => void }) {
  const template = templateById(templateId)
  const today = dateOf(useNow())
  const courses = useStore((s) => s.state.courses)
  const act = useStore((s) => s.act)
  const toast = useToast()
  const [title, setTitle] = useState('')
  const [courseId, setCourseId] = useState('')
  const [due, setDue] = useState(() => defaultDue(today))
  const [draft, setDraft] = useState<ParamDraft>(() => (template ? defaultParams(template) : {}))
  const preview = useMemo(() => previewTemplate(templateId, draft, today), [templateId, draft, today])

  if (!template || !preview) return null

  const save = () => {
    const task = buildFromTemplate(templateId, resolveDraft(template, draft), {
      title: title.trim() || undefined,
      courseId: courseId || undefined,
      due,
      today,
    })
    act.addTasks([task])
    toast.show(`Added ${task.title}, ${preview.chunks.length} pieces`, { action: { label: 'Undo', onClick: () => act.deleteTask({ id: task.id }) } })
    onSaved()
  }

  return (
    <Stack gap={4}>
      <TextInput label="Title" hint={`Leave blank to call it ${template.name}.`} value={title} onChange={setTitle} placeholder={template.name} />
      <Select label="Class" value={courseId} onChange={setCourseId} options={classOptions(courses)} />
      <DateTimeInput label="Finish by" value={due} onChange={(v) => v && setDue(v)} />
      <ParamFields template={template} draft={draft} onChange={(k, v) => setDraft((d) => ({ ...d, [k]: v }))} />
      <TemplatePreviewCard preview={preview} />
      <div className="tk-sticky-actions">
        <Button onClick={save} fullWidth>
          Add {template.name.toLowerCase()} to my tasks
        </Button>
      </div>
    </Stack>
  )
}
