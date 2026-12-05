import { describe, expect, it } from 'vitest'
import type { Chunk, PrepRule, Task, TaskKind } from '../../types'
import { reducers } from '../../engine/actions'
import { initialState } from '../../engine/initial'
import { applyRuleChanges, cleanPrepRules, matchesRule, planRuleApply, ruleFor, ruleLabel, undoRuleChanges, upsertRule } from './prepRules'

const q: PrepRule = { id: 'q', type: 'quiz', minutes: 0 }
const w = (word: string, minutes = 15, id = word): PrepRule => ({ id, word, minutes })

describe('matchesRule / ruleFor', () => {
  it('matches by type and by whole word', () => {
    expect(matchesRule(q, 'Ch 2 Quiz')).toBe(true)
    expect(matchesRule(q, 'Ch 2 Test')).toBe(false)
    expect(matchesRule(w('vocab'), 'Vocab list 4')).toBe(true)
    expect(matchesRule(w('vocab'), 'Vocabulary list')).toBe(false)
    expect(matchesRule(w('unit 3'), 'Review (Unit 3)')).toBe(true)
    expect(matchesRule(w('c++'), 'Intro to C++ hw')).toBe(true)
    expect(matchesRule({ id: 'x', minutes: 5 }, 'anything')).toBe(false)
  })
  it('word rules beat type rules, list order within each', () => {
    const course = { prepRules: [q, w('vocab', 15, 'a'), w('chapter', 10, 'b'), { id: 'r', type: 'reading' as const, minutes: 5 }] }
    expect(ruleFor(course, 'Vocab quiz')?.id).toBe('a')
    expect(ruleFor(course, 'Chapter vocab quiz')?.id).toBe('a')
    expect(ruleFor(course, 'Unit quiz')?.id).toBe('q')
    expect(ruleFor(course, 'Worksheet')).toBeUndefined()
    expect(ruleFor({}, 'Quiz')).toBeUndefined()
    expect(ruleFor(undefined, 'Quiz')).toBeUndefined()
  })
})

describe('upsertRule', () => {
  it('replaces the same type or same word (any case) in place', () => {
    const rules = [q, w('Vocab', 15, 'v'), { id: 't', type: 'test' as const, minutes: 60 }]
    expect(upsertRule(rules, { id: 'q2', type: 'quiz', minutes: 30 })).toEqual([{ id: 'q2', type: 'quiz', minutes: 30 }, rules[1], rules[2]])
    expect(upsertRule(rules, w(' vocab ', 20, 'v2'))[1]).toMatchObject({ id: 'v2', minutes: 20 })
    expect(upsertRule(rules, { id: 'n', type: 'lab', minutes: 5 })).toHaveLength(4)
    expect(upsertRule(undefined, q)).toEqual([q])
  })
  it('caps at 20, dropping the oldest', () => {
    let rules: PrepRule[] = []
    for (let i = 0; i < 25; i++) rules = upsertRule(rules, w(`w${i}`, 10, `id${i}`))
    expect(rules).toHaveLength(20)
    expect(rules[0].id).toBe('id5')
    expect(rules[19].id).toBe('id24')
  })
  it('does not mutate', () => {
    const rules = [q]
    upsertRule(rules, { id: 'z', type: 'quiz', minutes: 9 })
    expect(rules).toEqual([q])
  })
})

describe('word phrases', () => {
  it('spaces match any whitespace, specials stay literal', () => {
    expect(matchesRule(w('vocab quiz'), 'Vocab  quiz 3')).toBe(true)
    expect(matchesRule(w('vocab quiz'), 'Vocab\u00a0quiz 3')).toBe(true)
    expect(matchesRule(w('a.b'), 'axb')).toBe(false)
    expect(matchesRule(w('a.b'), 'a.b notes')).toBe(true)
  })
  it('cleanPrepRules keeps the last rule for a type or word', () => {
    const out = cleanPrepRules([
      { id: 'a', type: 'lab', minutes: 5 },
      { id: 'b', word: 'Vocab', minutes: 5 },
      { id: 'c', type: 'lab', minutes: 9 },
      { id: 'd', word: 'vocab', minutes: 7 },
    ])
    expect(out).toEqual([{ id: 'c', type: 'lab', minutes: 9 }, { id: 'd', word: 'vocab', minutes: 7 }])
  })
})

describe('ruleLabel', () => {
  it('reads well', () => {
    expect(ruleLabel(q)).toBe('Quizzes')
    expect(ruleLabel(w('vocab'))).toBe('Title has "vocab"')
  })
})

describe('cleanPrepRules', () => {
  it('keeps valid rules and trims words', () => {
    expect(cleanPrepRules([{ id: 'a', type: 'lab', minutes: 0 }, { id: 'b', word: ' x ', minutes: 600 }])).toEqual([
      { id: 'a', type: 'lab', minutes: 0 },
      { id: 'b', word: 'x', minutes: 600 },
    ])
  })
  it('drops bad shapes', () => {
    expect(cleanPrepRules('x')).toBeUndefined()
    expect(cleanPrepRules([])).toBeUndefined()
    expect(
      cleanPrepRules([
        null, 3, [],
        { type: 'lab', minutes: 5 },
        { id: 'a', type: 'lab', word: 'x', minutes: 5 },
        { id: 'a', minutes: 5 },
        { id: 'a', type: 'nope', minutes: 5 },
        { id: 'a', type: 'lab', minutes: -1 },
        { id: 'a', type: 'lab', minutes: 601 },
        { id: 'a', type: 'lab', minutes: 2.5 },
        { id: 'a', type: 'lab', minutes: '5' },
        { id: 'a', word: '   ', minutes: 5 },
        { id: 'a', word: 'x'.repeat(31), minutes: 5 },
        { id: 'a', word: 4, minutes: 5 },
      ]),
    ).toBeUndefined()
    expect(cleanPrepRules([{ id: 'a', word: 'x'.repeat(30), minutes: 5 }])).toHaveLength(1)
  })
  it('keeps at most 20', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ id: `r${i}`, word: `w${i}`, minutes: 5 }))
    expect(cleanPrepRules(many)).toHaveLength(20)
  })
})

const NOW = '2030-01-01T08:00'
let n = 0
const makeChunks = (title: string, _kind: TaskKind, estMin: number): Chunk[] => [{ id: `m${++n}`, title, estMin, loggedMin: 0, done: false }]
const chunk = (id: string, estMin: number, extra: Partial<Chunk> = {}): Chunk => ({ id, title: 't', estMin, loggedMin: 0, done: false, ...extra })
const task = (id: string, title: string, chunks: Chunk[], extra: Partial<Task> = {}): Task => ({
  id, title, courseId: 'c1', kind: 'homework', due: '2030-01-01T09:00', originalDue: '2030-01-01T09:00', chunks,
  source: { type: 'canvas', uid: id }, createdOn: '2029-12-01', ...extra,
})
const cr = (...rules: PrepRule[]) => ({ id: 'c1', prepRules: rules })
const plan = (tasks: Task[], rule: PrepRule, rules: PrepRule[] = [rule], pushed = new Set<string>()) =>
  planRuleApply(tasks, cr(...rules), rule, makeChunks, NOW, pushed)

describe('planRuleApply', () => {
  it('no prep: marks matching unfinished tasks of that class, including started ones', () => {
    const tasks = [
      task('a', 'Quiz 1', [chunk('1', 30)]),
      task('b', 'Quiz 2', [chunk('2', 30, { done: true }), chunk('3', 30)]),
      task('c', 'Quiz 3', [chunk('4', 30, { done: true })]),
      task('d', 'Quiz 4', [chunk('5', 30)], { cut: true }),
      task('e', 'Quiz 5', [chunk('6', 30)], { cut: true, noPrep: true }),
      task('f', 'Quiz 6', [chunk('7', 30)], { courseId: 'c2' }),
      task('g', 'Essay', [chunk('8', 30)]),
    ]
    const r = plan(tasks, q)
    expect(r.changes.map((c) => c.before.id)).toEqual(['a', 'b'])
    expect(r.changes[0].after).toEqual({ ...tasks[0], cut: true, noPrep: true })
    expect(r.leftStarted).toBe(0)
  })
  it('a time: re-pieces untouched tasks, puts no-prep tasks back, leaves started ones', () => {
    const rule: PrepRule = { id: 'r', type: 'quiz', minutes: 45 }
    const tasks = [
      task('a', 'Quiz 1', [chunk('1', 30)]),
      task('b', 'Quiz 2', [chunk('2', 30, { done: true }), chunk('3', 30)]),
      task('c', 'Quiz 3', [chunk('4', 30, { loggedMin: 10 })]),
      task('d', 'Quiz 4', [chunk('5', 30)], { cut: true, noPrep: true }),
      task('e', 'Quiz 5', [chunk('6', 20), chunk('7', 25)]),
      task('f', 'Quiz 6', [chunk('8', 30)], { cut: true }),
      task('g', 'Quiz 7', [chunk('9', 30, { done: true })]),
    ]
    const r = plan(tasks, rule)
    expect(r.changes.map((c) => c.before.id)).toEqual(['a', 'd'])
    expect(r.leftStarted).toBe(2)
    const a = r.changes[0].after
    expect(a.chunks[0]).toMatchObject({ title: 'Quiz 1', estMin: 45 })
    expect('cut' in a).toBe(false)
    const d = r.changes[1].after
    expect('cut' in d || 'noPrep' in d).toBe(false)
  })
  it('skips tasks that already total the rule minutes', () => {
    const rule: PrepRule = { id: 'r', type: 'quiz', minutes: 45 }
    expect(plan([task('a', 'Quiz', [chunk('1', 20), chunk('2', 25, { done: true })])], rule)).toEqual({ changes: [], leftStarted: 0 })
  })
  it('uses a word rule', () => {
    const r = plan([task('a', 'Vocab 4', [chunk('1', 30)]), task('b', 'Quiz', [chunk('2', 30)])], w('vocab', 10))
    expect(r.changes.map((c) => c.before.id)).toEqual(['a'])
  })
  it('only touches Canvas tasks', () => {
    const rule: PrepRule = { id: 'e', type: 'essay', minutes: 120 }
    const tasks = [
      task('m', 'Essay', [chunk('1', 30)], { source: { type: 'manual' } }),
      task('x', 'Essay 2', [chunk('2', 30)], { source: { type: 'template' } }),
      task('c', 'Essay 3', [chunk('3', 30)]),
    ]
    expect(plan(tasks, rule).changes.map((c) => c.before.id)).toEqual(['c'])
  })
  it('respects rule precedence', () => {
    const vocab = w('vocab', 15, 'v')
    const quiz: PrepRule = { id: 'q', type: 'quiz', minutes: 0 }
    const tasks = [task('a', 'Vocab Quiz 12', [chunk('1', 30)]), task('b', 'Unit Quiz', [chunk('2', 30)])]
    expect(plan(tasks, quiz, [vocab, quiz]).changes.map((c) => c.before.id)).toEqual(['b'])
    expect(plan(tasks, vocab, [vocab, quiz]).changes.map((c) => c.before.id)).toEqual(['a'])
  })
  it('skips tasks already due', () => {
    const tasks = [task('a', 'Quiz', [chunk('1', 30)], { due: '2030-01-01T08:00' }), task('b', 'Quiz 2', [chunk('2', 30)], { due: '2029-12-31T09:00' })]
    expect(plan(tasks, q).changes).toEqual([])
    expect(plan(tasks, { id: 'q', type: 'quiz', minutes: 30 }).changes).toEqual([])
  })
  it('pushed pieces count as started for a time rule', () => {
    const rule: PrepRule = { id: 'r', type: 'quiz', minutes: 45 }
    const r = plan([task('a', 'Quiz', [chunk('1', 30)])], rule, [rule], new Set(['1']))
    expect(r).toEqual({ changes: [], leftStarted: 1 })
  })
})

describe('apply and undo in place', () => {
  const rule: PrepRule = { id: 'r', type: 'essay', minutes: 90 }
  const mk = () => {
    const tasks = [
      task('a', 'Essay 1', [chunk('1', 30)], { maxPerDayMin: undefined, startOn: '2029-12-20' }),
      task('b', 'Lab', [chunk('2', 30)], { maxPerDayMin: 45 }),
      task('c', 'Essay 2', [chunk('3', 30)]),
    ]
    return { ...initialState(), tasks }
  }
  it('keeps position and other fields', () => {
    const st = mk()
    const { changes } = plan(st.tasks, rule)
    const next = reducers.replaceAll(st, applyRuleChanges(st, changes))
    expect(next.tasks.map((t) => t.id)).toEqual(['a', 'b', 'c'])
    expect(next.tasks[0]).toMatchObject({ startOn: '2029-12-20', due: '2030-01-01T09:00' })
    expect('maxPerDayMin' in next.tasks[0] && next.tasks[0].maxPerDayMin !== undefined).toBe(false)
    expect(next.tasks[0].chunks[0].estMin).toBe(90)
    expect(next.tasks[1]).toBe(st.tasks[1])
  })
  it('undo restores only untouched tasks', () => {
    const st = mk()
    const { changes } = plan(st.tasks, rule)
    const applied = applyRuleChanges(st, changes)
    // task c was changed again by the user; task a still as applied
    const edited = { ...applied, tasks: applied.tasks.map((t) => (t.id === 'c' ? { ...t, chunks: [{ ...t.chunks[0], done: true }] } : t)) }
    const undone = undoRuleChanges(edited, changes)
    expect(undone.tasks[0]).toEqual(st.tasks[0])
    expect(undone.tasks[2]).toBe(edited.tasks[2])
    expect(undoRuleChanges({ ...applied, tasks: applied.tasks.filter((t) => t.id !== 'a') }, changes).tasks.map((t) => t.id)).toEqual(['b', 'c'])
  })
  it('undo of no prep clears the flags', () => {
    const st = mk()
    const { changes } = plan(st.tasks, { id: 'n', type: 'essay', minutes: 0 }, [{ id: 'n', type: 'essay', minutes: 0 }])
    const applied = applyRuleChanges(st, changes)
    expect(applied.tasks[0]).toMatchObject({ cut: true, noPrep: true })
    expect(undoRuleChanges(applied, changes).tasks[0]).toEqual(st.tasks[0])
  })
})
