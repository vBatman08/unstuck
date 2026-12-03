// DayBlocks: one day's time blocks as chips, with +30m / -30m / + Block and reset to the usual week.
//   <DayBlocks date="2026-12-03" compact />
// The planner's chips ("4:00pm-6:00pm" with a labelled x) and tiny +30m / -30m / + Block buttons.
// The add-block form is inline on laptop and the bottom Sheet under 600px.
import { useState } from 'react'
import { X } from 'lucide-react'
import { blocksForDate } from '../../engine/schedule'
import { clockToMin, fmtDate, fmtMin, minToClock } from '../../engine/time'
import { useNow, useStore } from '../../store'
import { Button, IconButton, Sheet, Stack, Text, TimeInput, useIsNarrow, useToast } from '../../ui'
import type { ISODate, TimeBlock } from '../../types'
import { checkBlock, fmtRange } from './blockMath'
import { useDayPlan } from './useDayPlan'
import './blocks.css'

/** Put one day's own block entry back exactly as it was (or remove the entry). Used by Undo. */
function restoreDay(date: ISODate, prev: TimeBlock[] | undefined): void {
  useStore.setState((s) => {
    const rest = { ...s.state.dayBlocks }
    if (prev === undefined) delete rest[date]
    else rest[date] = prev
    return { state: { ...s.state, dayBlocks: rest } }
  })
}

export function DayBlocks({ date, compact }: { date: ISODate; compact?: boolean }) {
  const state = useStore((s) => s.state)
  const act = useStore((s) => s.act)
  const now = useNow()
  const toast = useToast()
  const plan = useDayPlan(date)
  const narrow = useIsNarrow()
  const [open, setOpen] = useState(false)
  const [start, setStart] = useState('16:00')
  const [end, setEnd] = useState('18:00')
  const [error, setError] = useState<string | undefined>()

  const blocks = blocksForDate(state, date)
  const custom = date in state.dayBlocks
  const label = fmtDate(date)
  const busyOf = (id: string) => plan?.blocks.find((p) => p.block.id === id)?.busyOverlapMin ?? 0

  const snapshot = () => state.dayBlocks[date]
  const withUndo = (message: string, prev: TimeBlock[] | undefined) =>
    toast.show(message, { action: { label: 'Undo', onClick: () => restoreDay(date, prev) } })

  const add30 = () => {
    const prev = snapshot()
    const before = useStore.getState().state
    act.quickAddTime({ date, minutes: 30, now })
    if (useStore.getState().state === before) {
      toast.show(`${label} already runs to 11:59pm. Add a block earlier in the day instead.`)
      return
    }
    withUndo(`Added 30m to ${label}.`, prev)
  }
  const cut30 = () => {
    const prev = snapshot()
    act.removeTime({ date, minutes: 30 })
    withUndo(`Removed 30m from ${label}.`, prev)
  }
  const removeOne = (b: TimeBlock) => {
    const prev = snapshot()
    act.removeBlock({ date, id: b.id })
    withUndo(`Removed ${fmtRange(b)} on ${label}.`, prev)
  }
  const reset = () => {
    const prev = snapshot()
    act.resetDay({ date })
    withUndo(`${label} is back to the usual week.`, prev)
  }
  const openSheet = () => {
    const last = blocks[blocks.length - 1]
    if (last) {
      const s = Math.min(clockToMin(last.start) + last.minutes + 30, 22 * 60)
      setStart(minToClock(s))
      setEnd(minToClock(Math.min(s + 60, 23 * 60 + 59)))
    } else {
      setStart('16:00')
      setEnd('18:00')
    }
    setError(undefined)
    setOpen(true)
  }
  const save = () => {
    const res = checkBlock(blocks, start, end)
    if (!res.ok) {
      setError(res.error)
      return
    }
    const prev = snapshot()
    act.addBlock({ date, start: res.start, minutes: res.minutes })
    setOpen(false)
    withUndo(`Added ${fmtRange(res)} on ${label}.`, prev)
  }

  const form = (
    <>
      <TimeInput label="Start" value={start} onChange={(v) => { setStart(v); setError(undefined) }} />
      <TimeInput label="End" value={end} onChange={(v) => { setEnd(v); setError(undefined) }} error={error} />
    </>
  )

  return (
    <div className={compact ? 'blk blk--compact' : 'blk'}>
      {blocks.length === 0 ? (
        <Text variant="small" muted>No time set for this day.</Text>
      ) : (
        <ul className="blk-chips" aria-label={`Time blocks for ${label}`}>
          {blocks.map((b) => {
            const busy = busyOf(b.id)
            return (
              <li key={b.id} className="blk-chip">
                <span className="blk-chip-text">
                  <span className="u-text--numeric">{fmtRange(b)}</span>
                  {busy > 0 ? <span className="blk-busy">{fmtMin(busy)} busy</span> : null}
                </span>
                <IconButton aria-label={`Remove ${fmtRange(b)} on ${label}`} icon={<X aria-hidden="true" />} onClick={() => removeOne(b)} />
              </li>
            )
          })}
        </ul>
      )}
      <div className="blk-tools">
        <Button size="tiny" variant="secondary" onClick={add30} aria-label={`Add 30m to ${label}`}>+30m</Button>
        <Button size="tiny" variant="secondary" onClick={cut30} disabled={blocks.length === 0} aria-label={`Remove 30m from ${label}`}>{'\u221230m'}</Button>
        <Button size="tiny" variant="secondary" onClick={open ? () => setOpen(false) : openSheet} aria-expanded={narrow ? undefined : open} aria-label={`Add a block on ${label}`}>+ Block</Button>
        <span className="blk-usual">
          <Text variant="small" muted as="span">{custom ? 'Custom times for this day.' : 'Using the usual week.'}</Text>
          {custom ? <Button size="tiny" variant="ghost" onClick={reset} aria-label={`Reset ${label} to the usual week`}>Reset to usual</Button> : null}
        </span>
      </div>
      {open && !narrow ? (
        <form
          className="blk-form"
          aria-label={`Add a block on ${label}`}
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(false)
          }}
        >
          {form}
          <Button size="tiny" type="submit">Add block</Button>
          <Button size="tiny" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
        </form>
      ) : null}
      <Sheet
        open={open && narrow}
        onClose={() => setOpen(false)}
        title={`Add a block on ${label}`}
        footer={<Button onClick={save}>Add block</Button>}
      >
        <Stack gap={4}>
          {form}
          <Text variant="small" muted>Work is planned inside blocks. Nothing is planned outside them.</Text>
        </Stack>
      </Sheet>
    </div>
  )
}
