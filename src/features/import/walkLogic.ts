// The guided import's decisions as pure functions: what one step saves, which waiting items a no-prep rule takes,
// the history that "Back" undoes, and the counts for the end summary. No React, no clock, no storage.
import type { AssignmentType, Chunk, Course, ISODate, PrepRule, Task, TaskKind } from '../../types'
import { assignmentType, defaultMinutes, kindForType, TYPE_LABELS } from '../courses/assignmentType'
import { matchesRule, ruleFor, upsertRule } from '../courses/prepRules'
import { type InboxItem, taskFromItem } from './triage'

/** The time chips on a card, in minutes. 0 is "No prep". "Other" is a stepper. */
export const TIME_CHIPS: readonly number[] = [0, 15, 30, 45, 60, 90, 120, 180, 240]

/** Where the time starts: a word rule that fits the title, else the class's rule for this type, else the default for the type. */
export function startingMinutes(course: Pick<Course, 'prepRules'> | undefined, title: string, type: AssignmentType): number {
  const rules = course?.prepRules ?? []
  const word = rules.find((r) => r.word !== undefined && matchesRule(r, title))
  if (word) return word.minutes
  const byType = rules.find((r) => r.type === type)
  return byType ? byType.minutes : defaultMinutes(type)
}

/** Items whose class has a No prep rule that fits them (`auto`), and the rest. Order is kept. */
export function splitNoPrep(items: readonly InboxItem[], courses: readonly Course[]): { auto: InboxItem[]; rest: InboxItem[] } {
  const auto: InboxItem[] = []
  const rest: InboxItem[] = []
  for (const i of items) {
    const course = i.courseId ? courses.find((c) => c.id === i.courseId) : undefined
    if (course && ruleFor(course, i.title)?.minutes === 0) auto.push(i)
    else rest.push(i)
  }
  return { auto, rest }
}

export type Outcome = 'added' | 'done' | 'skip' | 'noPrep'

/** One saved assignment: the waiting item as it was, the task made from it, and what happened. */
export interface Saved {
  item: InboxItem
  taskId: string
  outcome: Outcome
}

/** One step of the walk: the card's decision plus anything it set to no prep, and a rule it made. */
export interface Step {
  saved: Saved[]
  rule?: { courseId: string; before: PrepRule[] | undefined }
}

export interface Log {
  steps: Step[]
  /** Saved without a card before the first step (an old rule took them). Not undone by Back. */
  quiet: Saved[]
}

export const emptyLog = (): Log => ({ steps: [], quiet: [] })
export const pushStep = (log: Log, step: Step): Log => ({ ...log, steps: [...log.steps, step] })
export const addQuiet = (log: Log, saved: Saved[]): Log => (saved.length === 0 ? log : { ...log, quiet: [...log.quiet, ...saved] })
/** Takes the last step off. `step` is undefined when there is nothing to undo. */
export function popStep(log: Log): { log: Log; step?: Step } {
  const step = log.steps[log.steps.length - 1]
  return step ? { log: { ...log, steps: log.steps.slice(0, -1) }, step } : { log }
}

export interface Tally {
  added: number
  done: number
  skip: number
  noPrep: number
}

export function tally(log: Log): Tally {
  const t: Tally = { added: 0, done: 0, skip: 0, noPrep: 0 }
  for (const s of [...log.quiet, ...log.steps.flatMap((x) => x.saved)]) t[s.outcome] += 1
  return t
}

/** "3 added to your plan · 1 already done · 2 not scheduled · 4 no prep". Zero counts are left out; empty when all are zero. */
export function summaryLine(t: Tally): string {
  return [
    t.added > 0 ? `${t.added} added to your plan` : '',
    t.done > 0 ? `${t.done} already done` : '',
    t.skip > 0 ? `${t.skip} not scheduled` : '',
    t.noPrep > 0 ? `${t.noPrep} no prep` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

export interface StepEnv {
  today: ISODate
  makeId: () => string
  makeChunks: (title: string, kind: TaskKind, estMin: number) => Chunk[]
  maxPerDay: (kind: TaskKind) => number
}

export type Button = 'add' | 'done' | 'skip'

export interface StepPlan {
  /** Tasks to add, the card's first. */
  tasks: Task[]
  step: Step
  /** Waiting items still to go through (the card's item and the ones a rule took are gone). */
  rest: InboxItem[]
  /** The class's new rule list, when a rule was made. */
  rulePatch?: { courseId: string; prepRules: PrepRule[] }
  /** "2 more Bio quizzes set to no prep." when a No prep rule just made took others. */
  note?: string
}

const sized = (i: InboxItem, t: AssignmentType): InboxItem => ({ ...i, kind: kindForType(t), estMin: defaultMinutes(t) })

/** Save these as no-prep tasks, each sized for its own type so "Put back in the plan" has real pieces. */
export function noPrepTasks(items: readonly InboxItem[], env: StepEnv): { tasks: Task[]; saved: Saved[] } {
  const tasks = items.map((i) => taskFromItem(sized(i, assignmentType(i.title)), { action: 'noPrep' }, env))
  return { tasks, saved: items.map((item, k) => ({ item, taskId: tasks[k].id, outcome: 'noPrep' as const })) }
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many
}

function lower(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1)
}

/** Settle one card. `minutes` 0 with "add" is a no-prep task. `makeRule` (add only) also saves a class rule for this type. */
export function planStep(p: {
  item: InboxItem
  type: AssignmentType
  button: Button
  minutes: number
  makeRule: boolean
  waiting: readonly InboxItem[]
  courses: readonly Course[]
  env: StepEnv
}): StepPlan {
  const { item, type, button, minutes, env } = p
  const outcome: Outcome = button === 'done' ? 'done' : button === 'skip' ? 'skip' : minutes === 0 ? 'noPrep' : 'added'
  const decision = outcome === 'added' ? ({ action: 'add', minutes } as const) : outcome === 'noPrep' ? ({ action: 'noPrep' } as const) : outcome === 'done' ? ({ action: 'done' } as const) : ({ action: 'skip' } as const)
  const main = taskFromItem(sized(item, type), decision, env)
  const saved: Saved[] = [{ item, taskId: main.id, outcome }]
  const tasks = [main]

  let courses = [...p.courses]
  const course = item.courseId ? courses.find((c) => c.id === item.courseId) : undefined
  let step: Step = { saved }
  let rulePatch: StepPlan['rulePatch']
  let newRule: PrepRule | undefined
  if (p.makeRule && button === 'add' && course && type !== 'other') {
    newRule = { id: env.makeId(), type, minutes }
    const prepRules = upsertRule(course.prepRules, newRule)
    rulePatch = { courseId: course.id, prepRules }
    step = { saved, rule: { courseId: course.id, before: course.prepRules } }
    courses = courses.map((c) => (c.id === course.id ? { ...c, prepRules } : c))
  }

  const { auto, rest } = splitNoPrep(p.waiting.filter((i) => i.uid !== item.uid), courses)
  const more = noPrepTasks(auto, env)
  tasks.push(...more.tasks)
  saved.push(...more.saved)

  let note: string | undefined
  if (newRule && newRule.minutes === 0 && course) {
    const n = auto.filter((a) => a.courseId === course.id && matchesRule(newRule, a.title)).length
    if (n > 0) {
      const label = TYPE_LABELS[type]
      note = `${n} more ${course.name} ${lower(plural(n, label.singular, label.plural))} set to no prep.`
    }
  }
  return { tasks, step, rest, ...(rulePatch ? { rulePatch } : {}), ...(note ? { note } : {}) }
}
