import { describe, expect, it } from 'vitest'
import type { Chunk, Course, PrepRule } from '../../types'
import type { InboxItem } from './triage'
import { addQuiet, emptyLog, planStep, popStep, pushStep, splitNoPrep, startingMinutes, summaryLine, tally } from './walkLogic'
import type { StepEnv } from './walkLogic'

const item = (uid: string, title: string, courseId: string | null = 'c1', due = '2030-01-02T23:59'): InboxItem => ({
  uid, title, due, originalDue: due, kind: 'homework', estMin: 30, ...(courseId === null ? {} : { courseId }),
})
const course = (prepRules?: PrepRule[]): Course => ({ id: 'c1', name: 'Bio', color: 0, dailyHomeworkMin: 0, homeworkDays: [], ...(prepRules ? { prepRules } : {}) })
let n = 0
const env: StepEnv = {
  today: '2030-01-01',
  makeId: () => `id${++n}`,
  makeChunks: (title, _k, estMin): Chunk[] => [{ id: `ch${estMin}`, title, estMin, loggedMin: 0, done: false }],
  maxPerDay: () => 60,
}
const quizNone: PrepRule = { id: 'r1', type: 'quiz', minutes: 0 }

describe('startingMinutes', () => {
  it('uses the default for the type with no rules', () => {
    expect(startingMinutes(course(), 'Unit 3 Quiz', 'quiz')).toBe(45)
    expect(startingMinutes(undefined, 'Essay', 'essay')).toBe(180)
  })
  it('uses the class rule for the chosen type, and a word rule first', () => {
    const c = course([{ id: 'a', type: 'quiz', minutes: 15 }, { id: 'b', word: 'vocab', minutes: 10 }])
    expect(startingMinutes(c, 'Unit 3 Quiz', 'quiz')).toBe(15)
    expect(startingMinutes(c, 'Vocab quiz', 'quiz')).toBe(10)
    expect(startingMinutes(c, 'Unit 3 Quiz', 'test')).toBe(240)
  })
  it('can start on no prep', () => {
    expect(startingMinutes(course([quizNone]), 'Quiz 1', 'quiz')).toBe(0)
  })
})

describe('splitNoPrep', () => {
  it('takes items whose class has a fitting No prep rule, keeping order', () => {
    const items = [item('a', 'Quiz 1'), item('b', 'Essay 1'), item('c', 'Quiz 2', 'other'), item('d', 'Quiz 3', ''), item('e', 'Quiz 4', null), item('f', 'Quiz 5')]
    const r = splitNoPrep(items, [course([quizNone])])
    expect(r.auto.map((i) => i.uid)).toEqual(['a', 'f'])
    expect(r.rest.map((i) => i.uid)).toEqual(['b', 'c', 'd', 'e'])
  })
  it('a time rule takes nothing', () => {
    expect(splitNoPrep([item('a', 'Quiz 1')], [course([{ id: 'x', type: 'quiz', minutes: 15 }])]).auto).toEqual([])
  })
  it('a word rule with a time wins over a No prep type rule', () => {
    const c = course([{ id: 'w', word: 'unit', minutes: 20 }, quizNone])
    expect(splitNoPrep([item('a', 'Unit 3 Quiz')], [c]).auto).toEqual([])
  })
})

describe('planStep', () => {
  const base = { type: 'quiz' as const, minutes: 30, makeRule: false, courses: [course()], env }
  it('add saves a normal task with that time and the type kind', () => {
    const a = item('a', 'Quiz 1')
    const p = planStep({ ...base, item: a, button: 'add', waiting: [a, item('b', 'Quiz 2')] })
    expect(p.tasks).toHaveLength(1)
    const t = p.tasks[0]
    expect(t.cut).toBeUndefined()
    expect(t.kind).toBe('test')
    expect(t.chunks[0].estMin).toBe(30)
    expect(t.source).toEqual({ type: 'canvas', uid: 'a' })
    expect(p.rest.map((i) => i.uid)).toEqual(['b'])
    expect(p.step.saved.map((s) => s.outcome)).toEqual(['added'])
    expect(p.step.rule).toBeUndefined()
    expect(p.rulePatch).toBeUndefined()
  })
  it('add with no prep saves a cut, noPrep task sized for the type', () => {
    const a = item('a', 'Quiz 1')
    const t = planStep({ ...base, item: a, button: 'add', minutes: 0, waiting: [a] }).tasks[0]
    expect([t.cut, t.noPrep]).toEqual([true, true])
    expect(t.chunks[0].estMin).toBe(45)
  })
  it('done saves finished pieces, skip saves a cut task', () => {
    const a = item('a', 'Quiz 1')
    const d = planStep({ ...base, item: a, button: 'done', waiting: [a] })
    expect(d.tasks[0].chunks.every((c) => c.done && c.loggedMin === 0 && c.doneOn === undefined)).toBe(true)
    expect(d.step.saved[0].outcome).toBe('done')
    const s = planStep({ ...base, item: a, button: 'skip', waiting: [a] })
    expect([s.tasks[0].cut, s.tasks[0].noPrep]).toEqual([true, undefined])
    expect(s.step.saved[0].outcome).toBe('skip')
  })
  it('the checkbox saves a rule on add and can set later items to no prep', () => {
    const a = item('a', 'Quiz 1')
    const waiting = [a, item('b', 'Quiz 2'), item('c', 'Quiz 3'), item('d', 'Essay'), item('e', 'Quiz 4', 'other')]
    const p = planStep({ ...base, item: a, button: 'add', minutes: 0, makeRule: true, waiting })
    expect(p.rulePatch?.prepRules).toEqual([{ id: expect.any(String), type: 'quiz', minutes: 0 }])
    expect(p.step.rule).toEqual({ courseId: 'c1', before: undefined })
    expect(p.tasks).toHaveLength(3)
    expect(p.step.saved.map((s) => [s.item.uid, s.outcome])).toEqual([['a', 'noPrep'], ['b', 'noPrep'], ['c', 'noPrep']])
    expect(p.rest.map((i) => i.uid)).toEqual(['d', 'e'])
    expect(p.note).toBe('2 more Bio quizzes set to no prep.')
  })
  it('says it in the singular for one', () => {
    const a = item('a', 'Quiz 1')
    const p = planStep({ ...base, item: a, button: 'add', minutes: 0, makeRule: true, waiting: [a, item('b', 'Quiz 2')] })
    expect(p.note).toBe('1 more Bio quiz set to no prep.')
  })
  it('a time rule is saved but takes nothing and has no note', () => {
    const a = item('a', 'Quiz 1')
    const p = planStep({ ...base, item: a, button: 'add', makeRule: true, waiting: [a, item('b', 'Quiz 2')] })
    expect(p.rulePatch?.prepRules[0]).toMatchObject({ type: 'quiz', minutes: 30 })
    expect(p.rest).toHaveLength(1)
    expect(p.note).toBeUndefined()
  })
  it('keeps the old rules when adding one, and remembers them for Back', () => {
    const before = [{ id: 'old', type: 'lab' as const, minutes: 60 }]
    const a = item('a', 'Quiz 1')
    const p = planStep({ ...base, courses: [course(before)], item: a, button: 'add', makeRule: true, waiting: [a] })
    expect(p.rulePatch?.prepRules).toHaveLength(2)
    expect(p.step.rule?.before).toBe(before)
  })
  it('no rule from skip, done, other type, or a card without a class', () => {
    const a = item('a', 'Quiz 1')
    expect(planStep({ ...base, item: a, button: 'skip', makeRule: true, waiting: [a] }).rulePatch).toBeUndefined()
    expect(planStep({ ...base, item: a, type: 'other', button: 'add', makeRule: true, waiting: [a] }).rulePatch).toBeUndefined()
    const b = item('b', 'Quiz 1', '')
    expect(planStep({ ...base, item: b, button: 'add', makeRule: true, waiting: [b] }).rulePatch).toBeUndefined()
  })
  it('an old No prep rule takes later items without a new rule', () => {
    const a = item('a', 'Essay 1')
    const p = planStep({ ...base, courses: [course([quizNone])], type: 'essay', item: a, button: 'add', waiting: [a, item('b', 'Quiz 2')] })
    expect(p.step.saved.map((s) => s.item.uid)).toEqual(['a', 'b'])
    expect(p.note).toBeUndefined()
  })
})

describe('log', () => {
  it('pops the last step and tallies what is left', () => {
    const a = item('a', 'Quiz 1')
    const mk = (outcome: 'added' | 'done' | 'skip' | 'noPrep') => ({ saved: [{ item: a, taskId: 't', outcome }] })
    let log = addQuiet(emptyLog(), [{ item: a, taskId: 'q', outcome: 'noPrep' }])
    log = pushStep(pushStep(pushStep(log, mk('added')), mk('done')), mk('skip'))
    expect(tally(log)).toEqual({ added: 1, done: 1, skip: 1, noPrep: 1 })
    const r = popStep(log)
    expect(r.step?.saved[0].outcome).toBe('skip')
    expect(tally(r.log)).toEqual({ added: 1, done: 1, skip: 0, noPrep: 1 })
    expect(popStep(emptyLog()).step).toBeUndefined()
  })
  it('words the summary and leaves zeros out', () => {
    expect(summaryLine({ added: 3, done: 1, skip: 2, noPrep: 4 })).toBe('3 added to your plan · 1 already done · 2 not scheduled · 4 no prep')
    expect(summaryLine({ added: 2, done: 0, skip: 0, noPrep: 0 })).toBe('2 added to your plan')
    expect(summaryLine({ added: 0, done: 0, skip: 0, noPrep: 0 })).toBe('')
  })
})
