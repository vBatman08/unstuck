// Bulk due-date tools for the tasks picked in Select mode.
//   <BulkBar count={n} onChangeDates={...} onDone={...} />      sticky bar at the bottom of the list
//   <BulkDates open tasks={selectedTasks} onClose={...} />      the three tools in a sheet
import { useState } from 'react'
import { fmtClock, fmtDue } from '../../engine/time'
import { useStore } from '../../store'
import { Button, Card, NumberInput, Select, Sheet, Stack, Text, TimeInput, useToast } from '../../ui'
import type { Task } from '../../types'
import { earlyRuleChangeCount, resetChangeCount, shiftExample, snapshotDues } from './taskLogic'
import type { DueSnapshot } from './taskLogic'
import './tasks.css'

export function BulkBar({ count, onChangeDates, onDone }: { count: number; onChangeDates: () => void; onDone: () => void }) {
  return (
    <div className="tk-bulkbar" role="region" aria-label="Selected tasks">
      <Text strong aria-live="polite">
        {count} selected
      </Text>
      <div className="tk-bulkbar-actions">
        <Button onClick={onChangeDates} disabled={count === 0}>
          Change due dates
        </Button>
        <Button variant="secondary" onClick={onDone}>
          Done selecting
        </Button>
      </div>
    </div>
  )
}

export function BulkDates({ open, tasks, onClose }: { open: boolean; tasks: Task[]; onClose: () => void }) {
  const act = useStore((s) => s.act)
  const rule = useStore((s) => s.state.settings.earlyDueRule)
  const toast = useToast()
  const [amount, setAmount] = useState<number | undefined>(12)
  const [unit, setUnit] = useState<'hours' | 'days'>('hours')
  const [cutoff, setCutoff] = useState(rule.cutoff)
  const [moveTo, setMoveTo] = useState(rule.moveTo)

  const ids = tasks.map((t) => t.id)
  const earlyRule = { enabled: true, cutoff, moveTo }
  const earlyCount = earlyRuleChangeCount(tasks, earlyRule)
  const resetCount = resetChangeCount(tasks)
  const example = shiftExample(tasks, amount, unit)

  const withUndo = (message: string, run: () => void) => {
    const before: DueSnapshot = snapshotDues(tasks)
    run()
    toast.show(message, {
      action: { label: 'Undo', onClick: () => before.forEach((b) => act.updateTask({ id: b.id, patch: { due: b.due } })) },
    })
    onClose()
  }

  const n = (k: number) => `${k} ${k === 1 ? 'task' : 'tasks'}`

  return (
    <Sheet open={open} onClose={onClose} title={`Change due dates (${n(tasks.length)})`}>
      <Stack gap={5}>
        <Card>
          <Stack gap={3}>
            <Text strong as="h3">
              Move earlier
            </Text>
            <NumberInput label="By how much" value={amount} onChange={setAmount} min={0} max={999} />
            <Select
              label="Unit"
              value={unit}
              onChange={(v) => setUnit(v === 'days' ? 'days' : 'hours')}
              options={[
                { value: 'hours', label: 'Hours' },
                { value: 'days', label: 'Days' },
              ]}
            />
            <Text variant="small" muted aria-live="polite">
              {example ? `Example: ${example}.` : 'Enter a number to see an example.'}
            </Text>
            <Button
              disabled={!amount || amount <= 0 || tasks.length === 0}
              onClick={() => withUndo(`Moved ${n(tasks.length)} earlier by ${amount} ${unit}`, () => act.shiftDue({ taskIds: ids, amount: amount ?? 0, unit }))}
            >
              Move {n(tasks.length)} earlier
            </Button>
          </Stack>
        </Card>

        <Card>
          <Stack gap={3}>
            <Text strong as="h3">
              Due before {fmtClock(cutoff)} counts as the night before
            </Text>
            <TimeInput label="Due before" value={cutoff} onChange={(v) => v && setCutoff(v)} />
            <TimeInput label="Move to the day before at" value={moveTo} onChange={(v) => v && setMoveTo(v)} />
            <Text variant="small" muted aria-live="polite">
              This would change {earlyCount} of {n(tasks.length)}.
            </Text>
            <Button
              disabled={earlyCount === 0}
              onClick={() => withUndo(`Changed ${n(earlyCount)} to the night before`, () => act.applyEarlyRule({ taskIds: ids, rule: earlyRule }))}
            >
              Apply to {n(earlyCount)}
            </Button>
          </Stack>
        </Card>

        <Card>
          <Stack gap={3}>
            <Text strong as="h3">
              Reset to original dates
            </Text>
            <Text variant="small" muted aria-live="polite">
              {resetCount === 0
                ? 'None of these have moved from their original date.'
                : `${resetCount} of ${n(tasks.length)} differ from the date first entered${tasks[0] ? `, for example ${tasks.find((t) => t.due !== t.originalDue) ? fmtDue(tasks.find((t) => t.due !== t.originalDue)!.originalDue) : fmtDue(tasks[0].originalDue)}` : ''}.`}
            </Text>
            <Button variant="secondary" disabled={resetCount === 0} onClick={() => withUndo(`Reset ${n(resetCount)} to their original dates`, () => act.resetDue({ taskIds: ids }))}>
              Reset {n(resetCount)}
            </Button>
          </Stack>
        </Card>
      </Stack>
    </Sheet>
  )
}
