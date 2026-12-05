// First run: three short steps, each skippable. No account.
import { useEffect, useRef, useState } from 'react'
import { APP_NAME } from '../../config'
import { dateOf, newId } from '../../engine/time'
import { IS_EXTENSION } from '../../ext/env'
import { askSiteLazy } from '../../ext/bridge/lazy'
import { navigate } from '../../lib/router'
import { useNow, useStore } from '../../store'
import { Button, Chip, Row, Stack, Text, useToast } from '../../ui'
import { PRESETS, presetAdditions } from '../blocks/blockMath'
import { WeeklyBlocksEditor } from '../blocks/WeeklyBlocksEditor'
import { CourseManager } from '../courses/CourseManager'
import { useInbox } from '../import/inbox'
import { buildSampleState } from '../demo/sampleState'
import './onboarding.css'

export function Onboarding() {
  const act = useStore((s) => s.act)
  const now = useNow()
  const [step, setStep] = useState(1)
  const weekly = useStore((s) => s.state.weeklyBlocks)
  const toast = useToast()
  const [exact, setExact] = useState(false)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const mounted = useRef(false)
  useEffect(() => {
    if (mounted.current) titleRef.current?.focus()
    mounted.current = true
  }, [step])

  const finish = (to: string) => {
    act.updateSettings({ onboarded: true })
    navigate(to)
  }
  const addPreset = (p: (typeof PRESETS)[number]) => {
    const adds = presetAdditions(weekly, p).map((a) => ({ ...a, id: newId() }))
    if (adds.length === 0) {
      toast.show('Those times are already in your week.')
      return
    }
    adds.forEach((a) => act.addWeeklyBlock(a))
    toast.show(`Added ${adds.length} blocks.`, {
      action: { label: 'Undo', onClick: () => adds.forEach((a) => act.removeWeeklyBlock({ id: a.id })) },
    })
  }
  const loadSample = () => {
    const prev = useStore.getState().state
    // The waiting list belonged to the plan that is being replaced; Undo brings it back with the plan.
    const waiting = useInbox.getState().items
    act.replaceAll(buildSampleState(dateOf(now)))
    useInbox.getState().clear()
    navigate('/today')
    toast.show('Loaded a sample plan.', {
      action: {
        label: 'Undo',
        onClick: () => {
          act.replaceAll(prev)
          useInbox.getState().add(waiting)
        },
      },
    })
  }

  return (
    <main className="onb" aria-labelledby="onb-title">
      <div className="onb-inner">
        <div className="onb-brand">{APP_NAME}</div>
        <header className="onb-head">
          <Text variant="small" muted numeric>{step} of 3</Text>
          <Button variant="ghost" onClick={() => finish('/today')}>Skip setup</Button>
        </header>

        {step === 1 && (
          <Stack gap={4}>
            <Stack gap={2}>
              <h1 id="onb-title" className="onb-title" ref={titleRef} tabIndex={-1}>When can you work?</h1>
              <Text muted>Pick the hours you can usually study. You can change any day later.</Text>
              <Text variant="small" muted>No account needed. Everything stays on this device.</Text>
            </Stack>
            {exact ? (
              <WeeklyBlocksEditor />
            ) : (
              <Stack gap={3}>
                <Row gap={2} wrap>
                  {PRESETS.map((p) => (
                    <Chip key={p.id} selected={presetAdditions(weekly, p).length === 0} onClick={() => addPreset(p)}>
                      {p.label}
                    </Chip>
                  ))}
                </Row>
                <div>
                  <Button variant="ghost" onClick={() => setExact(true)}>Set exact times</Button>
                </div>
              </Stack>
            )}
            <div className="onb-nav onb-nav--end"><Button onClick={() => setStep(2)}>Next</Button></div>
            {IS_EXTENSION ? (
              <div>
                <Button
                  variant="ghost"
                  onClick={() => {
                    void askSiteLazy('plan').then((ok) => {
                      if (!ok) toast.show("Couldn't open the website from here.")
                    })
                  }}
                >
                  I already use Unstuck on the website: copy my plan
                </Button>
              </div>
            ) : null}
          </Stack>
        )}

        {step === 2 && (
          <Stack gap={4}>
            <Stack gap={2}>
              <h1 id="onb-title" className="onb-title" ref={titleRef} tabIndex={-1}>Your classes</h1>
              <Text muted>Optional. You can add daily homework time for each class, for example 20 minutes on school days.</Text>
            </Stack>
            <CourseManager />
            <div className="onb-nav">
              <Button variant="ghost" onClick={() => setStep(1)}>Back</Button>
              <Button onClick={() => setStep(3)}>Next</Button>
            </div>
          </Stack>
        )}

        {step === 3 && (
          <Stack gap={4}>
            <Stack gap={2}>
              <h1 id="onb-title" className="onb-title" ref={titleRef} tabIndex={-1}>What's due?</h1>
              <Text muted>Pick one. The plan fills itself in from your deadlines.</Text>
            </Stack>
            <Stack gap={3}>
              <Button fullWidth onClick={() => finish('/tasks?add=1')}>Start from a template</Button>
              <Button variant="secondary" fullWidth onClick={() => finish('/import')}>Import from Canvas</Button>
              <Button variant="secondary" fullWidth onClick={() => finish('/today')}>I'll add it later</Button>
            </Stack>
            <div className="onb-sample">
              <Stack gap={2}>
                <Text variant="small" muted>Want to look around first? This replaces what you have set up so far.</Text>
                <div>
                  <Button variant="ghost" onClick={loadSample}>Show me with sample data</Button>
                </div>
              </Stack>
            </div>
            <div>
              <Button variant="ghost" onClick={() => setStep(2)}>Back</Button>
            </div>
          </Stack>
        )}
      </div>
    </main>
  )
}
