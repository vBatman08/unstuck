import { describe, expect, it } from 'vitest'
import type { Course } from '../../types'
import { CREATE, classNames, defaultMapping, nextFreeColor, planCourses, rememberedClass, suggestedNames } from './reviewState'

const cand = (uid: string, over: { courseName?: string } = {}) => ({ uid, courseName: 'Econ', ...over })
const course = (id: string, name: string, color: number): Course => ({ id, name, color, dailyHomeworkMin: 0, homeworkDays: [] })
const toRows = <T,>(x: T[]): T[] => x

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
  it('creates only classes the rows use, with distinct colours', () => {
    const rows = toRows([
      cand('a', { courseName: 'Chem' }),
      cand('b', { courseName: 'Art' }),
      cand('d', { courseName: 'Econ 101' }),
      cand('e', { courseName: 'Misc' }),
    ])
    let n = 0
    const plan = planCourses(rows, { Chem: CREATE, Art: CREATE, 'Econ 101': 'c1', Misc: '' }, courses, () => `id${++n}`)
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
  it('finds a class that remembers a Canvas name', () => {
    const cs = [{ ...course('c1', 'Lang', 0), importNames: [LANG] }]
    expect(rememberedClass(LANG.toLowerCase(), cs)?.id).toBe('c1')
    expect(rememberedClass('Other', cs)).toBeUndefined()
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
