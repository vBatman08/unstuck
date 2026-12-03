import { describe, expect, it } from 'vitest'
import type { Course, EarlyDueRule, ImportCandidate } from '../../types'
import {
  CREATE,
  applyRule,
  bulkLeaveOut,
  bulkSetEstimate,
  bulkSetKind,
  bulkShift,
  classNames,
  confirmLabel,
  defaultMapping,
  nextFreeColor,
  planCourses,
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
