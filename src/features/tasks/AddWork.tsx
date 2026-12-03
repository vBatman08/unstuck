// "Add work" sheet: a short choice first, then the template list, one template, finals week, or the manual form.
//   <AddWorkSheet open={open} onClose={() => ...} />
import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { navigate } from '../../lib/router'
import { Button, Sheet, Stack, Text } from '../../ui'
import { FinalsWeek } from '../templates/FinalsWeek'
import { TemplateForm } from '../templates/TemplateForm'
import { FINALS_WEEK_ID, TemplatePicker } from '../templates/TemplatePicker'
import { templateById } from '../templates/templateLogic'
import { ManualAdd } from './ManualAdd'
import './tasks.css'

type Step = { name: 'choose' } | { name: 'manual' } | { name: 'templates' } | { name: 'template'; id: string } | { name: 'finals' }

export function AddWorkSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [step, setStep] = useState<Step>({ name: 'choose' })

  const close = () => {
    setStep({ name: 'choose' })
    onClose()
  }

  const title =
    step.name === 'choose'
      ? 'Add work'
      : step.name === 'manual'
        ? 'Add it myself'
        : step.name === 'templates'
          ? 'Use a template'
          : step.name === 'finals'
            ? 'Finals week'
            : (templateById(step.id)?.name ?? 'Template')

  const back: Step | undefined =
    step.name === 'choose' ? undefined : step.name === 'template' || step.name === 'finals' ? { name: 'templates' } : { name: 'choose' }

  return (
    <Sheet open={open} onClose={close} title={title}>
      <Stack gap={4}>
        {back ? (
          <div>
            <Button variant="ghost" icon={<ArrowLeft aria-hidden="true" />} onClick={() => setStep(back)}>
              Back
            </Button>
          </div>
        ) : null}

        {step.name === 'choose' ? (
          <Stack gap={4}>
            <Stack gap={2}>
              <Button size="lg" fullWidth onClick={() => setStep({ name: 'templates' })}>
                Use a template
              </Button>
              <Text variant="small" muted>
                Essay, exam, reading and more. Each is split into pieces with time estimates.
              </Text>
            </Stack>
            <Stack gap={2}>
              <Button variant="secondary" fullWidth onClick={() => setStep({ name: 'manual' })}>
                Add it myself
              </Button>
              <Text variant="small" muted>
                Give it a title, a deadline and an estimate.
              </Text>
            </Stack>
            <Stack gap={2}>
              <Button variant="secondary" fullWidth onClick={() => navigate('/import')}>
                Import from Canvas
              </Button>
              <Text variant="small" muted>
                Paste your Canvas calendar link and pick what to add.
              </Text>
            </Stack>
          </Stack>
        ) : null}

        {step.name === 'manual' ? <ManualAdd onSaved={close} /> : null}
        {step.name === 'templates' ? (
          <TemplatePicker onPick={(id) => setStep(id === FINALS_WEEK_ID ? { name: 'finals' } : { name: 'template', id })} />
        ) : null}
        {step.name === 'template' ? <TemplateForm key={step.id} templateId={step.id} onSaved={close} /> : null}
        {step.name === 'finals' ? <FinalsWeek onSaved={() => {
              setStep({ name: 'choose' })
              navigate('/today')
            }} /> : null}
      </Stack>
    </Sheet>
  )
}
