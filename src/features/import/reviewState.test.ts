import { describe, expect, it } from 'vitest'
import type { Course, EarlyDueRule, ImportCandidate } from '../../types'
import {
  CREATE,
  applyRule,
  bulkLeaveOut,
  bulkSetEstimate,
  bulkSetKind,
  bulkShift,
  classLabel,
  classNames,
  confirmLabel,
  defaultMapping,
  nextFreeColor,
  planCourses,
  suggestedNames,
  setEstimate,
  setKind,
  summarize,
  summaryLine,
  toCandidates,
  toRows,
} from './reviewState'

const cand = (uid: string, over: Partial<ImportCandidate> = {}): ImportCandidate => ({
  uid,
  title: uid,
  courseName: 'Econ',
  due: '2026-12-10T08:00',
  originalDue: '2026-12-10T08:00',
  kind: 'homework',
  estMin: 30,
  include: true,
  ...over,
})
const rule: EarlyDueRule = { enabled: true, cutoff: '09:00', moveTo: '21:00' }
const course = (id: string, name: string, color: number): Course => ({ id, name, color, dailyHomeworkMin: 0, homeworkDays: [] })

describe('applyRule', () => {
  it('moves early dues from originalDue and can undo it', () => {
    const rows = toRows([cand('a')])
    const on = applyRule(rows, rule)
    expect(on[0].due).toBe('2026-12-09T21:00')
    expect(on[0].originalDue).toBe('2026-12-10T08:00')
    expect(applyRule(on, { ...rule, enabled: false })[0].due).toBe('2026-12-10T08:00')
  })
  it('leaves hand-shifted rows alone', () => {
    const rows = bulkShift(toRows([cand('a')]), new Set(['a']), 1, 'days')
    expect(applyRule(rows, rule)[0].due).toBe('2026-12-09T08:00')
  })
})

describe('kind and estimate', () => {
  it('resets the estimate to the kind default unless edited', () => {
    const rows = toRows([cand('a'), cand('b')])
    const next = setKind(setEstimate(rows, 'b', 50), 'a', 'test')
    expect(next[0].estMin).toBe(240)
    expect(setKind(next, 'b', 'project')[1].estMin).toBe(50)
  })
  it('bulk kind respects edited rows, bulk estimate marks them edited', () => {
    const rows = toRows([cand('a'), cand('b')])
    const ids = new Set(['a', 'b'])
    const est = bulkSetEstimate(rows, new Set(['b']), 75)
    const kind = bulkSetKind(est, ids, 'project')
    expect(kind.map((r) => r.estMin)).toEqual([180, 75])
    expect(kind.map((r) => r.kind)).toEqual(['project', 'project'])
  })
})

describe('bulk', () => {
  it('shifts earlier by hours and days', () => {
    const rows = toRows([cand('a', { due: '2026-12-10T21:00' })])
    expect(bulkShift(rows, new Set(['a']), 3, 'hours')[0].due).toBe('2026-12-10T18:00')
    expect(bulkShift(rows, new Set(['a']), 2, 'days')[0].due).toBe('2026-12-08T21:00')
  })
  it('leaves rows out', () => {
    const rows = bulkLeaveOut(toRows([cand('a'), cand('b')]), new Set(['a']))
    expect(rows.map((r) => r.include)).toEqual([false, true])
  })
})

describe('summary', () => {
  it('counts new, updates, total and left out', () => {
    const rows = toRows([
      cand('a', { estMin: 60 }),
      cand('b', { estMin: 90 }),
      cand('c', { existingTaskId: 't1' }),
      cand('d', { include: false }),
    ])
    const s = summarize(rows)
    expect(s).toEqual({ count: 3, newCount: 2, updateCount: 1, totalMin: 150, leftOutCount: 1 })
    expect(summaryLine(s)).toBe('3 assignments, 2h 30m')
    expect(confirmLabel(s)).toBe('Add 2 assignments and update 1 due date')
  })
  it('words the confirm button for each case', () => {
    expect(confirmLabel(summarize(toRows([cand('a')])))).toBe('Add 1 assignment')
    expect(confirmLabel(summarize(toRows([cand('a', { existingTaskId: 't' })])))).toBe('Update 1 due date')
    expect(confirmLabel(summarize(toRows([cand('a', { include: false })])))).toBe('Nothing selected to add')
  })
})

describe('toRows / toCandidates', () => {
  it('marks excluded rows as startedOut and round-trips', () => {
    const rows = toRows([cand('a', { include: false })])
    expect(rows[0].startedOut).toBe(true)
    expect(toCandidates(rows)[0]).toEqual(cand('a', { include: false }))
  })
})

describe('class mapping', () => {
  const courses = [course('c1', 'Econ 101', 0), course('c2', 'Biology', 1)]
  it('lists distinct names and matches existing classes loosely', () => {
    const rows = toRows([cand('a', { courseName: 'econ 101' }), cand('b', { courseName: 'Chem' }), cand('c', { courseName: 'Chem' })])
    expect(classNames(rows)).toEqual(['Chem', 'econ 101'])
    expect(defaultMapping(classNames(rows), courses)).toEqual({ Chem: CREATE, 'econ 101': 'c1' })
  })
  it('picks the next free colour', () => {
    expect(nextFreeColor([0, 1, 3])).toBe(2)
    expect(nextFreeColor([0, 1, 2, 3, 4, 5, 6, 7, 0])).toBe(1)
  })
  it('creates only classes used by included rows, with distinct colours', () => {
    const rows = toRows([
      cand('a', { courseName: 'Chem' }),
      cand('b', { courseName: 'Art' }),
      cand('c', { courseName: 'Skipped', include: false }),
      cand('d', { courseName: 'Econ 101' }),
      cand('e', { courseName: 'Misc' }),
    ])
    let n = 0
    const plan = planCourses(rows, { Chem: CREATE, Art: CREATE, Skipped: CREATE, 'Econ 101': 'c1', Misc: '' }, courses, () => `id${++n}`)
    expect(plan.toCreate.map((c) => [c.name, c.color])).toEqual([['Art', 2], ['Chem', 3]])
    expect(plan.courseMap).toEqual({ Art: 'id1', Chem: 'id2', 'Econ 101': 'c1' })
  })
})

describe('class mapping with short names', () => {
  const LANG = 'AP English Language and Composition-131-S1-Kistler'
  it('prefers a class that remembers the Canvas name, even if renamed', () => {
    const cs = [{ ...course('c1', 'My Lang class', 0), importNames: [LANG] }, course('c2', 'AP Lang', 1)]
    expect(defaultMapping([LANG], cs)).toEqual({ [LANG]: 'c1' })
  })
  it('matches a class named like the short name', () => {
    expect(defaultMapping([LANG], [course('c2', 'AP Lang', 1)])).toEqual({ [LANG]: 'c2' })
    expect(defaultMapping(['Calculus-1-S1-X'], [course('c3', 'calc', 1)])).toEqual({ 'Calculus-1-S1-X': 'c3' })
  })
  it('creates when nothing matches', () => {
    expect(defaultMapping([LANG], [course('c1', 'Biology', 0)])).toEqual({ [LANG]: CREATE })
  })
  it('suggests short names', () => {
    expect(suggestedNames([LANG, 'ECON 101'])).toEqual({ [LANG]: 'AP Lang', 'ECON 101': 'ECON 101' })
  })
  it('labels a Canvas class by the choice', () => {
    const cs = [course('c1', 'My Lang', 0)]
    expect(classLabel(LANG, 'c1', cs, {})).toBe('My Lang')
    expect(classLabel(LANG, CREATE, cs, { [LANG]: ' Lang ' })).toBe('Lang')
    expect(classLabel(LANG, CREATE, cs, { [LANG]: ' ' })).toBe('AP Lang')
    expect(classLabel(LANG, '', cs, {})).toBe('AP Lang')
  })
})

describe('loose class matching', () => {
  it('does not let short class names capture new classes', () => {
    const cs = [course('c1', 'CS', 0), course('c2', 'PE', 1), course('c3', 'Bio', 2)]
    const a = 'AP Physics 1-2-S1-Kim'
    const b = 'Spanish 3-201-FY-Pearson'
    expect(defaultMapping([a, b], cs)).toEqual({ [a]: CREATE, [b]: CREATE })
  })
  it('still matches whole words', () => {
    const cs = [course('c1', 'World History', 0)]
    const a = 'World History | Period 3 | Garcia'
    const b = 'Honors World History-2-S1-Lee'
    expect(defaultMapping([a, b], cs)).toEqual({ [a]: 'c1', [b]: 'c1' })
  })
})

describe('planCourses with short names', () => {
  it('reuses an existing class with the same name instead of a duplicate', () => {
    const A = 'AP Calculus AB-204-S2-Nguyen'
    const rows = toRows([cand('a', { courseName: A })])
    const cs = [course('c1', 'calc ab', 0)]
    const plan = planCourses(rows, { [A]: CREATE }, cs, () => 'n1')
    expect(plan.toCreate).toEqual([])
    expect(plan.courseMap).toEqual({ [A]: 'c1' })
    expect(plan.patches).toEqual([{ id: 'c1', importNames: [A] }])
  })
  const A = 'AP Calculus AB-204-S2-Nguyen'
  const B = 'AP Calculus AB-205-S2-Lee'
  it('uses the typed short name and records the Canvas names', () => {
    const rows = toRows([cand('a', { courseName: A })])
    const plan = planCourses(rows, { [A]: CREATE }, [], () => 'n1', { [A]: '  Calc  ' })
    expect(plan.toCreate).toEqual([{ id: 'n1', name: 'Calc', color: 0, dailyHomeworkMin: 0, homeworkDays: [], importNames: [A] }])
  })
  it('falls back to the suggestion when the name is empty', () => {
    const rows = toRows([cand('a', { courseName: A })])
    expect(planCourses(rows, { [A]: CREATE }, [], () => 'n1', { [A]: '  ' }).toCreate[0].name).toBe('Calc AB')
  })
  it('merges Canvas names with the same short name (any case) into one class', () => {
    const rows = toRows([cand('a', { courseName: A }), cand('b', { courseName: B })])
    let n = 0
    const plan = planCourses(rows, { [A]: CREATE, [B]: CREATE }, [], () => `n${++n}`, { [A]: 'Calc', [B]: 'calc' })
    expect(plan.toCreate).toHaveLength(1)
    expect(plan.courseMap).toEqual({ [A]: 'n1', [B]: 'n1' })
    expect(plan.toCreate[0].importNames).toEqual([A, B])
  })
  it('patches existing classes with the new importNames only when something is new', () => {
    const rows = toRows([cand('a', { courseName: A }), cand('b', { courseName: B })])
    const cs = [{ ...course('c1', 'Calc', 0), importNames: [A] }]
    const plan = planCourses(rows, { [A]: 'c1', [B]: 'c1' }, cs, () => 'x')
    expect(plan.patches).toEqual([{ id: 'c1', importNames: [A, B] }])
    expect(planCourses(rows.slice(0, 1), { [A]: 'c1' }, cs, () => 'x').patches).toEqual([])
  })
})
