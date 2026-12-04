// The review step for Canvas assignments. Nothing is saved until Confirm.
import { useMemo, useState } from 'react'
import { ListChecks, Pencil } from 'lucide-react'
import { fmtDue } from '../../engine/time'
import type { Course, EarlyDueRule, TaskKind } from '../../types'
import { Button, ChipGroup, Disclosure, MinutesStepper, NumberInput, Row, Select, Stack, Tag, Text, TextInput, TimeInput, Toggle } from '../../ui'
import type { ChipOption } from '../../ui'
import {
  CREATE,
  NONE,
  applyRule,
  bulkLeaveOut,
  bulkSetEstimate,
  bulkSetKind,
  bulkShift,
  classLabel,
  classNames,
  confirmLabel,
  defaultMapping,
  setEstimate,
  setInclude,
  setKind,
  setTitle,
  suggestedNames,
  summarize,
  summaryLine,
} from './reviewState'
import type { ReviewRow } from './reviewState'
import { shortClassName } from '../courses/nickname'

const KINDS: ChipOption<TaskKind>[] = [
  { value: 'homework', label: 'Homework' },
  { value: 'project', label: 'Project' },
  { value: 'test', label: 'Test' },
]

export interface ImportReviewProps {
  rows: ReviewRow[]
  onRows: (rows: ReviewRow[]) => void
  courses: Course[]
  /** Saved early-due rule from settings. */
  savedRule: EarlyDueRule
  onRememberRule: (rule: EarlyDueRule) => void
  /** Class choices (class name -> course id, CREATE or NONE). */
  mapping: Record<string, string>
  onMapping: (m: Record<string, string>) => void
  /** Short name for each Canvas class that becomes a new class (Canvas name -> short name). */
  newNames: Record<string, string>
  onNewNames: (m: Record<string, string>) => void
  rule: EarlyDueRule
  onRule: (r: EarlyDueRule) => void
  onConfirm: () => void
  onCancel: () => void
}

/** Initial class mapping for freshly loaded rows. */
export function initialMapping(rows: ReviewRow[], courses: Course[]): Record<string, string> {
  return defaultMapping(classNames(rows), courses)
}

/** Starting short names for freshly loaded rows. */
export function initialNewNames(rows: ReviewRow[]): Record<string, string> {
  return suggestedNames(classNames(rows))
}

function RowItem({ label, row, rows, onRows, selectMode, selected, onSelect }: {
  /** The class to show: the chosen class or the new short name, not the raw Canvas name. */
  label: string
  row: ReviewRow
  rows: ReviewRow[]
  onRows: (r: ReviewRow[]) => void
  selectMode: boolean
  selected: boolean
  onSelect: (on: boolean) => void
}) {
  const moved = row.due !== row.originalDue
  return (
    <li className={`imp-row${row.include ? '' : ' imp-row--out'}`}>
      {selectMode ? (
        <label className="imp-check imp-r-sel">
          <input type="checkbox" checked={selected} onChange={(e) => onSelect(e.target.checked)} />
          <span className="u-sr-only">Select {row.title}</span>
        </label>
      ) : null}
      <label className="imp-check imp-r-inc">
        <input type="checkbox" checked={row.include} onChange={(e) => onRows(setInclude(rows, row.uid, e.target.checked))} />
        <span className="u-sr-only">Include {row.title}</span>
      </label>
      <div className="imp-r-title">
        <TextInput label="Title" hideLabel value={row.title} onChange={(v) => onRows(setTitle(rows, row.uid, v))} />
        <Text variant="small" muted>
          {row.courseName ? `${label}. ` : 'No class in the feed. '}
          Due {fmtDue(row.due)}
          {moved ? ` (was ${fmtDue(row.originalDue)})` : ''}
          {row.existingTaskId ? <strong className="imp-update"> Already in your plan: due date will update</strong> : null}
        </Text>
      </div>
      <div className="imp-r-kind">
        <ChipGroup label={`Kind of ${row.title}`} hideLabel options={KINDS} value={row.kind} onChange={(k) => onRows(setKind(rows, row.uid, k))} />
      </div>
      {row.existingTaskId ? null : (
        <div className="imp-r-est">
          <MinutesStepper label={`Estimate for ${row.title}`} hideLabel value={row.estMin} min={5} step={row.estMin >= 120 ? 30 : 15} onChange={(v) => onRows(setEstimate(rows, row.uid, v))} />
        </div>
      )}
    </li>
  )
}

export function ImportReview(p: ImportReviewProps) {
  const { rows, onRows } = p
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [shiftAmt, setShiftAmt] = useState<number | undefined>(1)
  const [shiftUnit, setShiftUnit] = useState<'hours' | 'days'>('days')
  const [bulkMin, setBulkMin] = useState(30)

  const summary = useMemo(() => summarize(rows), [rows])
  const names = useMemo(() => classNames(rows), [rows])
  const main = rows.filter((r) => !r.startedOut)
  const out = rows.filter((r) => r.startedOut)
  const pick = (uid: string, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s)
      if (on) n.add(uid)
      else n.delete(uid)
      return n
    })
  const rowProps = (r: ReviewRow) => ({
    row: r,
    rows,
    onRows,
    selectMode,
    label: classLabel(r.courseName ?? '', p.mapping[r.courseName ?? ''], p.courses, p.newNames),
    selected: selected.has(r.uid),
    onSelect: (on: boolean) => pick(r.uid, on),
  })
  const setRule = (r: EarlyDueRule) => {
    p.onRule(r)
    onRows(applyRule(rows, r))
  }
  const ruleSaved = JSON.stringify(p.rule) === JSON.stringify(p.savedRule)
  const classOptions = [
    { value: CREATE, label: 'New class' },
    ...p.courses.map((c) => ({ value: c.id, label: c.name })),
    { value: NONE, label: 'No class' },
  ]

  return (
    <Stack gap={4}>
      <div className="imp-panel">
        <Stack gap={1}>
          <Text strong as="h3">
            {summaryLine(summary)}
          </Text>
          <Text variant="small" muted>
            {summary.updateCount > 0 ? `${summary.updateCount} already in your plan will only get a new due date. ` : ''}
            {summary.leftOutCount > 0 ? `${summary.leftOutCount} left out.` : 'Nothing is saved until you confirm.'}
          </Text>
        </Stack>
      </div>

      {names.length > 0 ? (
        <div className="imp-panel">
          <Stack gap={3}>
            <Text strong>Classes</Text>
            <ul className="imp-list imp-classes">
              {names.map((n) => {
                const choice = p.mapping[n] ?? NONE
                const existing = p.courses.find((c) => c.id === choice)
                const text = existing ? existing.name : (p.newNames[n] ?? shortClassName(n))
                return (
                  <li key={n} className="imp-cls">
                    <div className="imp-cls-main">
                      {choice === CREATE ? (
                        <span className="imp-cls-edit">
                          <input
                            className="imp-cls-name"
                            value={p.newNames[n] ?? ''}
                            placeholder={shortClassName(n)}
                            aria-label={`Short name for ${n}`}
                            onChange={(e) => p.onNewNames({ ...p.newNames, [n]: e.target.value })}
                          />
                          <Pencil aria-hidden="true" />
                        </span>
                      ) : existing ? (
                        <Tag color={existing.color}>{existing.name}</Tag>
                      ) : (
                        <Text muted>{shortClassName(n)}</Text>
                      )}
                      {text.trim() !== n ? (
                        <Text variant="small" muted className="imp-cls-canvas">
                          Canvas: {n}
                        </Text>
                      ) : null}
                    </div>
                    <select className="u-input imp-cls-select" aria-label={`Class for ${n}`} value={choice} onChange={(e) => p.onMapping({ ...p.mapping, [n]: e.target.value })}>
                      {classOptions.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </li>
                )
              })}
            </ul>
          </Stack>
        </div>
      ) : null}

      <div className="imp-panel">
        <Stack gap={3}>
          <Toggle
            label="Due early in the morning counts as the evening before"
            hint="Anything due before the first time moves to the second time on the day before."
            checked={p.rule.enabled}
            onChange={(enabled) => setRule({ ...p.rule, enabled })}
          />
          {p.rule.enabled ? (
            <Row gap={3} wrap align="end">
              <TimeInput label="Due before" value={p.rule.cutoff} onChange={(cutoff) => cutoff && setRule({ ...p.rule, cutoff })} />
              <TimeInput label="Moves to the day before at" value={p.rule.moveTo} onChange={(moveTo) => moveTo && setRule({ ...p.rule, moveTo })} />
            </Row>
          ) : null}
          {ruleSaved ? null : (
            <div>
              <Button variant="secondary" onClick={() => p.onRememberRule(p.rule)}>
                Remember this rule
              </Button>
            </div>
          )}
        </Stack>
      </div>

      <Row justify="between" wrap>
        <Text strong>Assignments</Text>
        <Button
          variant="secondary"
          icon={<ListChecks aria-hidden="true" />}
          onClick={() => {
            setSelectMode(!selectMode)
            setSelected(new Set())
          }}
        >
          {selectMode ? 'Done selecting' : 'Select several'}
        </Button>
      </Row>

      {selectMode ? (
        <div className="imp-panel imp-panel--sunken">
          <Stack gap={3}>
            <Row justify="between" wrap>
              <Text strong>{selected.size} selected</Text>
              <Row gap={2} wrap>
                <Button variant="ghost" onClick={() => setSelected(new Set(rows.map((r) => r.uid)))}>
                  Select all
                </Button>
                <Button variant="ghost" onClick={() => setSelected(new Set())}>
                  Select none
                </Button>
              </Row>
            </Row>
            <ChipGroup
              label="Set kind for selected"
              options={KINDS}
              value={undefined}
              onChange={(k) => selected.size > 0 && onRows(bulkSetKind(rows, selected, k))}
            />
            <Row gap={3} wrap align="end">
              <MinutesStepper label="Set estimate for selected" value={bulkMin} min={5} onChange={setBulkMin} />
              <Button variant="secondary" disabled={selected.size === 0} onClick={() => onRows(bulkSetEstimate(rows, selected, bulkMin))}>
                Set estimate
              </Button>
            </Row>
            <Row gap={3} wrap align="end">
              <NumberInput label="Move earlier by" value={shiftAmt} min={1} onChange={setShiftAmt} />
              <Select label="Unit" value={shiftUnit} onChange={(v) => setShiftUnit(v === 'hours' ? 'hours' : 'days')} options={[{ value: 'hours', label: 'hours' }, { value: 'days', label: 'days' }]} />
              <Button variant="secondary" disabled={selected.size === 0 || !shiftAmt || shiftAmt < 1} onClick={() => shiftAmt && onRows(bulkShift(rows, selected, shiftAmt, shiftUnit))}>
                Move earlier
              </Button>
            </Row>
            <div>
              <Button variant="danger" disabled={selected.size === 0} onClick={() => onRows(bulkLeaveOut(rows, selected))}>
                Leave out selected
              </Button>
            </div>
          </Stack>
        </div>
      ) : null}

      <ul className="imp-list imp-table" aria-label="Assignments to review">
        {main.map((r) => (
          <RowItem key={r.uid} {...rowProps(r)} />
        ))}
      </ul>
      {main.length === 0 ? <Text muted>Everything in this feed starts left out. Open "Left out" below to bring items back.</Text> : null}

      {out.length > 0 ? (
        <Disclosure summary={`Left out (${out.length})`}>
          <Stack gap={2}>
            <Text variant="small" muted>
              Already past due, or deleted from your plan before. Turn one on to bring it back.
            </Text>
            <ul className="imp-list imp-table" aria-label="Left out assignments">
              {out.map((r) => (
                <RowItem key={r.uid} {...rowProps(r)} />
              ))}
            </ul>
          </Stack>
        </Disclosure>
      ) : null}

      <div className="imp-confirm">
        <Button disabled={summary.count === 0} onClick={p.onConfirm}>
          {confirmLabel(summary)}
        </Button>
        <Button variant="ghost" onClick={p.onCancel}>
          Cancel and discard
        </Button>
      </div>
    </Stack>
  )
}
