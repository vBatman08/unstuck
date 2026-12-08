import { describe, expect, it } from 'vitest'
import type { IcsEvent } from '../../engine/ics'
import type { Course, ImportCandidate } from '../../types'
import { classesFound } from './classesFound'

const cand = (uid: string, courseName: string | undefined, include = true, extra: Partial<ImportCandidate> = {}): ImportCandidate => ({
  uid,
  title: uid,
  due: '2026-12-10T23:59',
  originalDue: '2026-12-10T23:59',
  kind: 'homework',
  estMin: 30,
  include,
  ...(courseName ? { courseName } : {}),
  ...extra,
})
const ev = (uid: string, summary: string): IcsEvent => ({ uid, summary, start: '2026-12-10T10:00', allDay: false, exdates: [], transparent: false })
const course = (id: string, name: string, color: number, importNames?: string[]): Course => ({ id, name, color, dailyHomeworkMin: 0, homeworkDays: [], ...(importNames ? { importNames } : {}) })
const state = (courses: Course[] = [], tasks: { uid: string }[] = [], ignored: string[] = []) =>
  ({ courses, ignoredUids: ignored, tasks: tasks.map((t, i) => ({ id: `t${i}`, source: { type: 'canvas', uid: t.uid } })) }) as never

describe('classesFound', () => {
  it('counts new, in plan, waiting and past per Canvas class', () => {
    const rows = classesFound(
      [cand('a', 'Biology-101-S1'), cand('b', 'Biology-101-S1'), cand('c', 'Biology-101-S1'), cand('d', 'Biology-101-S1', false), cand('e', 'Biology-101-S1')],
      state([], [{ uid: 'b' }]),
      new Set(['c']),
    )
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ canvasName: 'Biology-101-S1', fresh: 2, inPlan: 1, waiting: 1, past: 1, eventsOnly: 0, existing: false, noClass: false })
  })
  it('uses an existing class by name and colour, else the short name', () => {
    const rows = classesFound([cand('a', 'AP Lang'), cand('b', 'Chemistry-200-S1')], state([course('c1', 'AP Lang', 3)]), new Set())
    const lang = rows.find((r) => r.canvasName === 'AP Lang')
    expect(lang).toMatchObject({ className: 'AP Lang', existing: true, color: 3 })
    const chem = rows.find((r) => r.canvasName === 'Chemistry-200-S1')
    expect(chem?.existing).toBe(false)
    expect(chem?.color).toBeUndefined()
    expect(chem?.className).toBe('Chem')
  })
  it('finds a class a class already remembers', () => {
    const rows = classesFound([cand('a', 'Old Canvas Name 7')], state([course('c1', 'Math', 2, ['Old Canvas Name 7'])]), new Set())
    expect(rows[0]).toMatchObject({ className: 'Math', existing: true, color: 2 })
  })
  it('lists classes with something new first, then by name; No class last', () => {
    const rows = classesFound(
      [cand('a', 'Art'), cand('b', 'Zoology'), cand('c', undefined), cand('d', 'Biology'), cand('e', 'Art', false)],
      state([], [{ uid: 'a' }]),
      new Set(),
    )
    expect(rows.map((r) => r.className)).toEqual(['Bio', 'Zoology', 'Art', 'No class'])
    expect(rows[3]).toMatchObject({ noClass: true, canvasName: '', fresh: 1 })
  })
  it('does not count ignored assignments', () => {
    const rows = classesFound([cand('a', 'Art')], state([], [], ['a']), new Set())
    expect(rows[0]).toMatchObject({ fresh: 0, inPlan: 0, waiting: 0, past: 0 })
  })
  it('counts calendar events of a class that has no assignments', () => {
    const rows = classesFound([], state(), new Set(), [ev('event-calendar-event-1', 'Lab day [Physics [H]]'), ev('event-calendar-event-2', 'Quiz [Physics [H]]'), ev('event-calendar-event-3', 'Picnic')])
    expect(rows.map((r) => [r.canvasName, r.eventsOnly, r.fresh])).toEqual([['Physics [H]', 2, 0], ['', 1, 0]])
  })
  it('ignores assignment events and non-Canvas calendars', () => {
    expect(classesFound([cand('a', 'Art')], state(), new Set(), [ev('event-assignment-1', 'HW [Art]')])[0].eventsOnly).toBe(0)
    expect(classesFound([], state(), new Set(), [ev('abc@x', 'Party [Art]')])).toEqual([])
  })
})
