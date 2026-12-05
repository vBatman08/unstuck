// The guided import: one Canvas assignment at a time. Step 1 classes (only when needed), step 2 one card per assignment,
// step 4 the end. Every decision is saved the moment it is made; "Back" undoes the whole previous step.
import { useEffect, useMemo, useRef, useState } from 'react'
import { chunksForEstimate } from '../../engine/bulk'
import { defaultMaxPerDay } from '../../engine/actions'
import { dateOf, fmtDue, newId } from '../../engine/time'
import { navigate } from '../../lib/router'
import { useNow, useStore } from '../../store'
import type { AssignmentType, Course } from '../../types'
import { Button, ChipGroup, MinutesStepper, Select, Stack, Tag, Text } from '../../ui'
import type { ChipOption } from '../../ui'
import { ASSIGNMENT_TYPES, TYPE_LABELS, assignmentType } from '../courses/assignmentType'
import { ClassesPanel } from './ClassesPanel'
import { readWaiting, useInbox, useWaiting } from './inbox'
import { classNames, defaultMapping, planCourses, suggestedNames } from './reviewState'
import type { InboxItem } from './triage'
import { undoStep } from './walkActions'
import { TIME_CHIPS, addQuiet, emptyLog, noPrepTasks, planStep, popStep, pushStep, splitNoPrep, startingMinutes, summaryLine, tally } from './walkLogic'
import type { Button as Choice, StepEnv } from './walkLogic'

const OTHER = 'other'
const TIME_OPTIONS: ChipOption<string>[] = [
  ...TIME_CHIPS.map((m) => ({ value: String(m), label: m === 0 ? 'No prep' : m < 60 ? `${m}m` : m % 60 === 0 ? `${m / 60}h` : `${Math.floor(m / 60)}h ${m % 60}m` })),
  { value: OTHER, label: 'Other' },
]
const TYPE_OPTIONS = ASSIGNMENT_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t].singular }))

interface CardProps {
  item: InboxItem
  course: Course | undefined
  position: string
  note: string
  canBack: boolean
  onDecide: (choice: Choice, type: AssignmentType, minutes: number, makeRule: boolean) => void
  onBack: () => void
  onStop: () => void
}

function Card({ item, course, position, note, canBack, onDecide, onBack, onStop }: CardProps) {
  const [type, setType] = useState<AssignmentType>(() => assignmentType(item.title))
  const [minutes, setMinutes] = useState(() => startingMinutes(course, item.title, assignmentType(item.title)))
  const [custom, setCustom] = useState(false)
  const [touched, setTouched] = useState(false)
  const [rule, setRule] = useState(false)
  const isOther = minutes > 0 && (custom || !TIME_CHIPS.includes(minutes))
  const chip = minutes === 0 ? '0' : isOther ? OTHER : String(minutes)

  const pickType = (t: AssignmentType) => {
    setType(t)
    if (!touched) {
      setMinutes(startingMinutes(course, item.title, t))
      setCustom(false)
    }
  }
  const pickTime = (v: string) => {
    setTouched(true)
    if (v === OTHER) {
      setCustom(true)
      if (minutes === 0) setMinutes(30)
    } else {
      setCustom(false)
      setMinutes(Number(v))
    }
  }
  const headId = `imp-walk-${item.uid}`.replace(/[^A-Za-z0-9_-]/g, '_')

  return (
    <section className="imp-card" aria-labelledby={headId}>
      <p className="imp-pos">{position}</p>
      {note ? (
        <p className="imp-note">{note}</p>
      ) : null}
      <div className="imp-meta">
        {course ? <Tag color={course.color}>{course.name}</Tag> : null}
        <Text variant="small" muted>
          Due {fmtDue(item.due)}
        </Text>
      </div>
      <h3 id={headId} className="imp-title" tabIndex={-1} data-walk-focus>
        {item.title}
      </h3>
      <div className="imp-type">
        <Select label="Type of assignment" hideLabel value={type} onChange={(v) => pickType(v as AssignmentType)} options={TYPE_OPTIONS} />
      </div>
      <ChipGroup label="How long will it take?" options={TIME_OPTIONS} value={chip} onChange={pickTime} />
      {isOther ? (
        <MinutesStepper
          label="Minutes"
          value={minutes}
          min={5}
          max={600}
          step={minutes >= 120 ? 30 : 15}
          onChange={(v) => {
            setTouched(true)
            setMinutes(v)
          }}
        />
      ) : null}
      {course && type !== 'other' ? (
        <label className="imp-rule">
          <input type="checkbox" checked={rule} onChange={(e) => setRule(e.target.checked)} />
          <span>
            Do this for every {course.name} {TYPE_LABELS[type].singular.toLowerCase()}
          </span>
        </label>
      ) : null}
      <div className="imp-buttons">
        <Button size="lg" fullWidth onClick={() => onDecide('add', type, minutes, rule)}>
          Add to plan
        </Button>
        <div className="imp-buttons-row">
          <Button size="lg" variant="secondary" onClick={() => onDecide('done', type, minutes, false)}>
            Already done
          </Button>
          <Button size="lg" variant="secondary" onClick={() => onDecide('skip', type, minutes, false)}>
            Skip
          </Button>
        </div>
      </div>
      <div className="imp-foot">
        {canBack ? (
          <Button variant="ghost" onClick={onBack}>
            Back
          </Button>
        ) : (
          <span />
        )}
        <Button variant="ghost" onClick={onStop}>
          Stop for now
        </Button>
      </div>
    </section>
  )
}

export interface ImportWalkProps {
  /** Uids that stay on the list although they are past due (the ones "Go through them too" added). */
  keep: ReadonlySet<string>
  /** Close the walk-through: 'stop' is "Stop for now" (what is left stays waiting), 'done' is "See today". */
  onClose: (how: 'stop' | 'done') => void
}

export function ImportWalk({ keep, onClose }: ImportWalkProps) {
  const act = useStore((s) => s.act)
  const courses = useStore((s) => s.state.courses)
  const now = useNow()
  const waiting = useWaiting(keep)
  const [log, setLog] = useState(emptyLog)
  const [note, setNote] = useState('')
  /** After Back: show that card again even if an older rule would have taken it. */
  const [pinned, setPinned] = useState<string | null>(null)
  const [choices, setChoices] = useState<Record<string, string>>({})
  const [newNames, setNewNames] = useState<Record<string, string>>({})
  /** The text of the one live region. It is set after the new card has rendered, so it is announced. */
  const [said, setSaid] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const epoch = useInbox((s) => s.epoch)

  // The waiting list was cleared (plan erased, restored or replaced): what this walk did belongs to the old plan.
  useEffect(() => {
    setLog(emptyLog())
    setPinned(null)
    setNote('')
    setChoices({})
    setNewNames({})
  }, [epoch])
  useEffect(() => setSaid(note), [note])

  const env = (): StepEnv => ({ today: dateOf(now), makeId: newId, makeChunks: chunksForEstimate, maxPerDay: defaultMaxPerDay })

  // Step 3 with an old rule: items a No prep rule takes are saved without a card, before the first one is shown.
  const takeQuiet = () => {
    const { auto } = splitNoPrep(readWaiting(keep), useStore.getState().state.courses)
    if (auto.length === 0) return
    const r = noPrepTasks(auto, env())
    act.addTasks(r.tasks)
    useInbox.getState().remove(auto.map((i) => i.uid))
    setLog((l) => addQuiet(l, r.saved))
  }
  useEffect(takeQuiet, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Step 1: classes for items whose class is not chosen yet.
  const unsettled = useMemo(() => waiting.filter((i) => i.courseId === undefined && !!i.courseName), [waiting])
  const names = useMemo(() => classNames(unsettled), [unsettled])
  const mapping = useMemo(() => ({ ...defaultMapping(names, courses), ...choices }), [names, courses, choices])
  const suggestions = useMemo(() => ({ ...suggestedNames(names), ...newNames }), [names, newNames])

  const current = pinned ? waiting.find((i) => i.uid === pinned) : undefined
  const card = unsettled.length > 0 ? undefined : (current ?? waiting[0])
  const stage = unsettled.length > 0 ? 'classes' : card ? card.uid : 'end'

  useEffect(() => {
    root.current?.querySelector<HTMLElement>('[data-walk-focus]')?.focus()
  }, [stage])

  // "<i> of <n>" counts only what gets a card: items a No prep rule took without one are in neither.
  const takenQuiet = useMemo(() => new Set(splitNoPrep(waiting, courses).auto.map((i) => i.uid)), [waiting, courses])
  const cardsLeft = waiting.filter((i) => i.uid === card?.uid || !takenQuiet.has(i.uid)).length

  const continueClasses = () => {
    useInbox.getState().tidy()
    const plan = planCourses(unsettled, mapping, courses, newId, suggestions)
    for (const c of plan.toCreate) act.addCourse(c)
    for (const p of plan.patches) act.updateCourse({ id: p.id, patch: { importNames: p.importNames } })
    useInbox.getState().patch((i) => (i.courseId === undefined ? { ...i, courseId: i.courseName ? (plan.courseMap[i.courseName] ?? '') : '' } : i))
    takeQuiet()
  }

  const decide = (item: InboxItem, choice: Choice, type: AssignmentType, minutes: number, makeRule: boolean) => {
    const plan = planStep({ item, type, button: choice, minutes, makeRule, waiting: readWaiting(keep), courses: useStore.getState().state.courses, env: env() })
    if (plan.rulePatch) act.updateCourse({ id: plan.rulePatch.courseId, patch: { prepRules: plan.rulePatch.prepRules } })
    act.addTasks(plan.tasks)
    useInbox.getState().remove(plan.step.saved.map((s) => s.item.uid))
    setLog((l) => pushStep(l, plan.step))
    setNote(plan.note ?? '')
    setPinned(null)
  }

  const back = () => {
    const { log: rest, step } = popStep(log)
    if (!step) return
    undoStep(step)
    setPinned(step.saved[0].item.uid)
    setNote('')
    setLog(rest)
  }

  return (
    <div ref={root}>
      <p className="u-sr-only" role="status">
        {said}
      </p>
      {stage === 'classes' ? (
        <ClassesPanel
          names={names}
          courses={courses}
          mapping={mapping}
          onMapping={(m) => setChoices(m)}
          newNames={suggestions}
          onNewNames={(m) => setNewNames(m)}
          onContinue={continueClasses}
        />
      ) : card ? (
        <Card
          key={card.uid}
          item={card}
          course={courses.find((c) => c.id === card.courseId)}
          position={`${log.steps.length + 1} of ${log.steps.length + cardsLeft}`}
          note={note}
          canBack={log.steps.length > 0}
          onDecide={(choice, type, minutes, makeRule) => decide(card, choice, type, minutes, makeRule)}
          onBack={back}
          onStop={() => onClose('stop')}
        />
      ) : (
        <section className="imp-card" aria-labelledby="imp-end">
          <Stack gap={3}>
            <h3 id="imp-end" className="imp-title" tabIndex={-1} data-walk-focus>
              All caught up.
            </h3>
            {summaryLine(tally(log)) ? <Text>{summaryLine(tally(log))}</Text> : null}
            {note ? <p className="imp-note">{note}</p> : null}
            <div className="imp-foot">
              {log.steps.length > 0 ? (
                <Button variant="ghost" onClick={back}>
                  Back
                </Button>
              ) : (
                <span />
              )}
              <Button
                size="lg"
                onClick={() => {
                  onClose('done')
                  navigate('/today')
                }}
              >
                See today
              </Button>
            </div>
          </Stack>
        </section>
      )}
    </div>
  )
}
