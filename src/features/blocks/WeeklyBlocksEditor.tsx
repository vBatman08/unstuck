// WeeklyBlocksEditor: the usual week, Monday first, with add / edit / remove and one-tap presets. Optional free-period switch (Setup only).
import { useState } from 'react'
import { X } from 'lucide-react'
import { clockToMin, minToClock, newId } from '../../engine/time'
import { useStore } from '../../store'
import { Button, IconButton, Sheet, Stack, Text, TimeInput, Toggle, useToast } from '../../ui'
import type { WeeklyBlock } from '../../types'
import { PRESETS, WEEKDAY_NAMES, WEEK_ORDER, checkBlock, fmtRange, presetAdditions } from './blockMath'
import './blocks.css'

type Editing = { weekday: number; id?: string }

export function WeeklyBlocksEditor({ showFreePeriodSwitch = false }: { showFreePeriodSwitch?: boolean }) {
  const weekly = useStore((s) => s.state.weeklyBlocks)
  const act = useStore((s) => s.act)
  const freePeriod = useStore((s) => s.state.settings.freePeriod)
  const toast = useToast()
  const [editing, setEditing] = useState<Editing | null>(null)
  const [start, setStart] = useState('16:00')
  const [end, setEnd] = useState('18:00')
  const [error, setError] = useState<string | undefined>()

  const forDay = (wd: number) => weekly.filter((w) => w.weekday === wd).sort((a, b) => clockToMin(a.start) - clockToMin(b.start))

  const open = (e: Editing) => {
    const cur = e.id ? weekly.find((w) => w.id === e.id) : undefined
    setStart(cur?.start ?? '16:00')
    setEnd(cur ? minToClock(clockToMin(cur.start) + cur.minutes) : '18:00')
    setError(undefined)
    setEditing(e)
  }

  const save = () => {
    if (!editing) return
    const res = checkBlock(forDay(editing.weekday), start, end, editing.id)
    if (!res.ok) {
      setError(res.error)
      return
    }
    const day = WEEKDAY_NAMES[editing.weekday]
    if (editing.id) {
      const prev = weekly.find((w) => w.id === editing.id)
      const id = editing.id
      act.updateWeeklyBlock({ id, patch: { start: res.start, minutes: res.minutes } })
      if (prev) toast.show(`Changed ${day} to ${fmtRange(res)}.`, { action: { label: 'Undo', onClick: () => act.updateWeeklyBlock({ id, patch: { start: prev.start, minutes: prev.minutes } }) } })
    } else {
      const id = newId()
      act.addWeeklyBlock({ weekday: editing.weekday, start: res.start, minutes: res.minutes, id })
      toast.show(`Added ${fmtRange(res)} on ${day}s.`, { action: { label: 'Undo', onClick: () => act.removeWeeklyBlock({ id }) } })
    }
    setEditing(null)
  }

  const remove = (w: WeeklyBlock) => {
    act.removeWeeklyBlock({ id: w.id })
    toast.show(`Removed ${fmtRange(w)} on ${WEEKDAY_NAMES[w.weekday]}s.`, {
      action: { label: 'Undo', onClick: () => act.addWeeklyBlock({ id: w.id, weekday: w.weekday, start: w.start, minutes: w.minutes }) },
    })
  }

  const applyPreset = (id: string) => {
    const preset = PRESETS.find((p) => p.id === id)
    if (!preset) return
    const adds = presetAdditions(weekly, preset).map((a) => ({ ...a, id: newId() }))
    if (adds.length === 0) {
      toast.show('Those times are already in your week.')
      return
    }
    for (const a of adds) act.addWeeklyBlock(a)
    toast.show(`Added ${adds.length} ${adds.length === 1 ? 'block' : 'blocks'}.`, {
      action: { label: 'Undo', onClick: () => adds.forEach((a) => act.removeWeeklyBlock({ id: a.id })) },
    })
  }

  return (
    <div className="wk">
      <div className="wk-fill">
        <Text variant="small" strong as="span">Quick fill</Text>
        {PRESETS.map((p) => (
          <Button key={p.id} size="tiny" variant="secondary" onClick={() => applyPreset(p.id)}>
            + {p.label}
          </Button>
        ))}
      </div>
      <ul className="wk-rows">
        {WEEK_ORDER.map((wd) => {
          const list = forDay(wd)
          const name = WEEKDAY_NAMES[wd]
          return (
            <li key={wd} className="wk-row">
              <span className="wk-day">{name}</span>
              <ul className="wk-list" aria-label={`${name} blocks`}>
                {list.length === 0 ? <li><Text variant="small" muted>No time</Text></li> : null}
                {list.map((w) => (
                  <li key={w.id} className="wk-item">
                    <Button
                      size="tiny"
                      variant="ghost"
                      className="wk-time"
                      aria-label={`Edit ${name} ${fmtRange(w)}`}
                      onClick={() => open({ weekday: wd, id: w.id })}
                    >
                      <span className="u-text--numeric">{fmtRange(w)}</span>
                    </Button>
                    <IconButton aria-label={`Remove ${name} ${fmtRange(w)}`} icon={<X aria-hidden="true" />} onClick={() => remove(w)} />
                  </li>
                ))}
              </ul>
              <Button size="tiny" variant="secondary" className="wk-add" aria-label={`Add a block on ${name}`} onClick={() => open({ weekday: wd })}>+ Add</Button>
            </li>
          )
        })}
      </ul>
      {showFreePeriodSwitch ? (
        <Toggle
          label="Ask about my free period on school days"
          checked={freePeriod?.off !== true}
          onChange={(on) => act.updateSettings({ freePeriod: { ...freePeriod, off: on ? undefined : true } })}
        />
      ) : null}
      <Sheet
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing ? `${editing.id ? 'Change' : 'Add'} a block on ${WEEKDAY_NAMES[editing.weekday]}s` : 'Block'}
        footer={<Button onClick={save}>{editing?.id ? 'Save block' : 'Add block'}</Button>}
      >
        <Stack gap={4}>
          <TimeInput label="Start" value={start} onChange={(v) => { setStart(v); setError(undefined) }} />
          <TimeInput label="End" value={end} onChange={(v) => { setEnd(v); setError(undefined) }} error={error} />
        </Stack>
      </Sheet>
    </div>
  )
}
