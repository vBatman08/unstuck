import { describe, expect, it } from 'vitest'
import { fromDate } from '../../engine/time'
import { plannerItemsToEvents as map } from './map'

const ORIGIN = 'https://school.instructure.com'
const DUE = '2026-12-10T04:59:00Z'

const base = { context_type: 'Course', course_id: 5, context_name: 'ECON 101', planner_override: null }
const assignment = (over: Record<string, unknown> = {}, plannable: Record<string, unknown> = {}) => ({
  ...base,
  plannable_id: 11,
  plannable_type: 'assignment',
  submissions: { submitted: false, excused: false },
  html_url: '/courses/5/assignments/11',
  plannable: { id: 11, title: 'Problem set 5', due_at: DUE, assignment_id: null, ...plannable },
  ...over,
})
const quiz = (assignmentId: number | null, over: Record<string, unknown> = {}) => ({
  ...base,
  plannable_id: 77,
  plannable_type: 'quiz',
  submissions: false,
  html_url: '/courses/5/quizzes/77',
  plannable: { id: 77, title: 'Quiz 4', due_at: DUE, assignment_id: assignmentId },
  ...over,
})
const discussion = (assignmentId: number | null) => ({
  ...base,
  plannable_id: 88,
  plannable_type: 'discussion_topic',
  submissions: false,
  html_url: '/courses/5/discussion_topics/88',
  plannable: { id: 88, title: 'Week 2 discussion', due_at: assignmentId ? DUE : null, assignment_id: assignmentId },
})

describe('plannerItemsToEvents', () => {
  it('maps an assignment', () => {
    const [e] = map([assignment()], ORIGIN)
    expect(e.uid).toBe('event-assignment-11')
    expect(e.summary).toBe('Problem set 5 [ECON 101]')
    expect(e.start).toBe(fromDate(new Date(DUE)))
    expect(e.allDay).toBe(false)
    expect(e.url).toBe('https://school.instructure.com/courses/5/assignments/11')
  })
  it('uses the underlying assignment id for a graded quiz and discussion, skips ungraded ones', () => {
    expect(map([quiz(900)], ORIGIN)[0].uid).toBe('event-assignment-900')
    expect(map([discussion(901)], ORIGIN)[0].uid).toBe('event-assignment-901')
    expect(map([quiz(null), discussion(null)], ORIGIN)).toEqual([])
  })
  it('skips pages, calendar events, notes and checkpoints', () => {
    const other = (t: string) => ({ ...base, plannable_id: 1, plannable_type: t, plannable: { id: 1, title: 'x', due_at: DUE, assignment_id: 3 } })
    expect(map(['wiki_page', 'calendar_event', 'planner_note', 'announcement', 'sub_assignment', 'assessment_request'].map(other), ORIGIN)).toEqual([])
  })
  it('skips submitted, excused and marked-complete items', () => {
    expect(map([assignment({ submissions: { submitted: true } })], ORIGIN)).toEqual([])
    expect(map([assignment({ submissions: { excused: true } })], ORIGIN)).toEqual([])
    expect(map([assignment({ planner_override: { marked_complete: true } })], ORIGIN)).toEqual([])
    expect(map([assignment({ planner_override: { marked_complete: false, dismissed: true }, submissions: null })], ORIGIN)).toHaveLength(1)
  })
  it('skips items without a usable due date', () => {
    expect(map([assignment({}, { due_at: null })], ORIGIN)).toEqual([])
    expect(map([assignment({}, { due_at: 'not a date' })], ORIGIN)).toEqual([])
  })
  it('resolves relative and absolute links, ignoring unsafe ones', () => {
    expect(map([assignment({ html_url: 'https://other.example/a/1' })], ORIGIN)[0].url).toBe('https://other.example/a/1')
    expect(map([assignment({ html_url: 'javascript:alert(1)' })], ORIGIN)[0].url).toBeUndefined()
  })
  it('takes the brackets out of titles and class names', () => {
    const [e] = map([assignment({ context_name: 'BIO [Honors]' }, { title: '[Draft] Essay [1]' })], ORIGIN)
    expect(e.summary).toBe('Draft Essay 1 [BIO Honors]')
  })
  it('accepts string ids, falls back to the plannable id, and de-duplicates by uid', () => {
    expect(map([assignment({ plannable_id: '11' })], ORIGIN)[0].uid).toBe('event-assignment-11')
    expect(map([assignment({ plannable_id: undefined })], ORIGIN)[0].uid).toBe('event-assignment-11')
    expect(map([assignment(), assignment(), quiz(11)], ORIGIN)).toHaveLength(1)
  })
  it('survives junk input', () => {
    expect(map(null, ORIGIN)).toEqual([])
    expect(map({}, ORIGIN)).toEqual([])
    expect(map([null, 3, 'x', [], { plannable_type: 'assignment' }, { plannable_type: 'assignment', plannable: 5 }, assignment({ plannable_id: -4 }, { id: 0 })], ORIGIN)).toEqual([])
  })
})
