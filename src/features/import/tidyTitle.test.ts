import { describe, expect, it } from 'vitest'
import type { Course, ImportCandidate, Task } from '../../types'
import { tidyCandidates, tidyTitle, titlesToTidy } from './tidyTitle'

const CANVAS = 'Environmental Science AP-545-1(A)-S1-Flowers'

describe('tidyTitle', () => {
  it('removes the real Canvas example', () => {
    expect(tidyTitle(`Eco-City Project (${CANVAS})`, [])).toEqual({ title: 'Eco-City Project', className: CANVAS })
  })
  it('removes a known class name in round or square brackets, any case', () => {
    expect(tidyTitle('Quiz 3 (ap lang)', ['AP Lang'])).toEqual({ title: 'Quiz 3', className: 'ap lang' })
    expect(tidyTitle('Quiz 3 [AP Lang]', ['AP Lang'])).toEqual({ title: 'Quiz 3', className: 'AP Lang' })
  })
  it('keeps things that are not class names', () => {
    for (const t of ['Essay (Part 2)', 'Read ch 4 (optional)', 'HW (due Friday)', 'Notes (Unit 3)', 'Lab 4 (re-do)', 'Worksheet (pages 4-6)']) {
      expect(tidyTitle(t, [])).toEqual({ title: t })
    }
  })
  it('keeps counters that look like codes', () => {
    for (const t of ['Homework (Unit 2 - Q3)', 'Notes (Chapter 3 - Section 2)', 'Essay (Draft 1 - P3)', 'Lab (Station 4 - T2)', 'Project (Phase 1 - S2)', 'Discussion (Week 3 - Q1)']) {
      expect(tidyTitle(t, [])).toEqual({ title: t })
    }
  })
  it('removes a section number or a school year after the name', () => {
    expect(tidyTitle('Essay (ENGL-1301-004)', []).title).toBe('Essay')
    expect(tidyTitle('Chapter 4 (AP US History 2025-26)', []).title).toBe('Chapter 4')
    expect(tidyTitle('Chapter 4 (AP US History 2025/2026)', []).title).toBe('Chapter 4')
  })
  it('removes a known class name even when it starts like a counter', () => {
    expect(tidyTitle('Essay (Unit 2)', ['Unit 2'])).toEqual({ title: 'Essay', className: 'Unit 2' })
  })
  it('never empties the title', () => {
    expect(tidyTitle(`(${CANVAS})`, [])).toEqual({ title: `(${CANVAS})` })
    expect(tidyTitle('(AP Lang)', ['AP Lang'])).toEqual({ title: '(AP Lang)' })
  })
  it('leaves brackets that are not at the end', () => {
    expect(tidyTitle(`Lab (${CANVAS}) redo`, [])).toEqual({ title: `Lab (${CANVAS}) redo` })
    expect(tidyTitle('Notes (a (b) c) more', ['b'])).toEqual({ title: 'Notes (a (b) c) more' })
  })
  it('leaves mismatched brackets', () => {
    expect(tidyTitle('Essay AP Lang)', ['AP Lang'])).toEqual({ title: 'Essay AP Lang)' })
    expect(tidyTitle('Essay (AP Lang]', ['AP Lang'])).toEqual({ title: 'Essay (AP Lang]' })
  })
  it('only removes the last group', () => {
    expect(tidyTitle('Lab (Part 2) (AP Lang)', ['AP Lang'])).toEqual({ title: 'Lab (Part 2)', className: 'AP Lang' })
  })
  it('removes a leading class name with a colon or dash', () => {
    expect(tidyTitle('AP Lang: Essay 2', ['AP Lang'])).toEqual({ title: 'Essay 2', className: 'AP Lang' })
    expect(tidyTitle('AP Lang - Essay 2', ['AP Lang'])).toEqual({ title: 'Essay 2', className: 'AP Lang' })
    expect(tidyTitle('AP Lang: ', ['AP Lang'])).toEqual({ title: 'AP Lang: ' })
    expect(tidyTitle('AP Language: Essay', ['AP Lang'])).toEqual({ title: 'AP Language: Essay' })
  })
  it('leaves a plain title alone', () => {
    expect(tidyTitle('Chapter 3 homework', ['AP Lang'])).toEqual({ title: 'Chapter 3 homework' })
  })
})

const cand = (title: string, extra: Partial<ImportCandidate> = {}): ImportCandidate => ({
  uid: title, title, due: '2030-01-01T09:00', originalDue: '2030-01-01T09:00', kind: 'homework', estMin: 30, include: true, ...extra,
})
const course = (id: string, name: string, importNames?: string[]): Course => ({ id, name, color: 0, dailyHomeworkMin: 0, homeworkDays: [], ...(importNames ? { importNames } : {}) })

describe('tidyCandidates', () => {
  it('uses the candidate class name, class names and importNames; sets courseName when missing', () => {
    const out = tidyCandidates(
      [cand('A (Bio X)', { courseName: 'Bio X' }), cand('B (Chem Lee)'), cand(`C (${CANVAS})`), cand('D (Part 2)')],
      [course('1', 'Chem', ['Chem Lee'])],
    )
    expect(out.map((c) => c.title)).toEqual(['A', 'B', 'C', 'D (Part 2)'])
    expect(out[0].courseName).toBe('Bio X')
    expect(out[1].courseName).toBe('Chem Lee')
    expect(out[2].courseName).toBe(CANVAS)
    expect(out[3].courseName).toBeUndefined()
  })
  it('does not override an existing courseName', () => {
    const out = tidyCandidates([cand('A (Chem Lee)', { courseName: 'Other' })], [course('1', 'Chem', ['Chem Lee'])])
    expect(out[0]).toMatchObject({ title: 'A', courseName: 'Other' })
  })
})

const task = (id: string, title: string, source: Task['source'], chunkTitles: string[] = [title]): Task => ({
  id, title, kind: 'homework', due: '2030-01-01T09:00', originalDue: '2030-01-01T09:00', source, createdOn: '2030-01-01',
  chunks: chunkTitles.map((t, i) => ({ id: `${id}c${i}`, title: t, estMin: 30, loggedMin: 0, done: false })),
})

describe('titlesToTidy', () => {
  it('lists canvas tasks only, with the pieces to rename', () => {
    const tasks = [
      task('a', `Eco (${CANVAS})`, { type: 'canvas', uid: 'u' }, [`Eco (${CANVAS})`, 'Part 2 of 2']),
      task('b', `Eco (${CANVAS})`, { type: 'manual' }),
      task('c', 'Plain', { type: 'canvas', uid: 'v' }),
      task('d', 'Quiz (Chem)', { type: 'canvas', uid: 'w' }),
    ]
    expect(titlesToTidy(tasks, [course('1', 'Chem')])).toEqual([
      { id: 'a', from: `Eco (${CANVAS})`, to: 'Eco', chunkIds: ['ac0'] },
      { id: 'd', from: 'Quiz (Chem)', to: 'Quiz', chunkIds: ['dc0'] },
    ])
  })
})

describe('tidyCandidates: nested class brackets', () => {
  const cand = (title: string, courseName?: string): ImportCandidate => ({
    uid: 'u',
    title,
    due: '2026-12-10T23:59',
    originalDue: '2026-12-10T23:59',
    kind: 'homework',
    estMin: 30,
    include: true,
    ...(courseName ? { courseName } : {}),
  })
  it('moves a balanced trailing group with brackets inside into the class', () => {
    const [c] = tidyCandidates([cand('Essay [AP Lit [H] - 3]')], [])
    expect(c.title).toBe('Essay')
    expect(c.courseName).toBe('AP Lit [H] - 3')
  })
  it('leaves brackets that are not at the end, and a title that is only a group', () => {
    expect(tidyCandidates([cand('Read [pp. 3-4] of ch 2')], [])[0]).toEqual(cand('Read [pp. 3-4] of ch 2'))
    expect(tidyCandidates([cand('[AP Lit [H]]')], [])[0]).toEqual(cand('[AP Lit [H]]'))
  })
  it('does nothing when the class is already known', () => {
    expect(tidyCandidates([cand('Essay [x [y]]', 'Bio')], [])[0].courseName).toBe('Bio')
  })
})
