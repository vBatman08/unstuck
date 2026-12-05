import { describe, expect, it } from 'vitest'
import { ASSIGNMENT_TYPES, TYPE_LABELS, assignmentType, defaultMinutes, kindForType } from './assignmentType'

describe('assignmentType', () => {
  it.each([
    ['Argumentative Essay', 'essay'],
    ['DBQ practice', 'essay'],
    ['Final essay', 'essay'],
    ['Science fair poster', 'project'],
    ['Group Presentation', 'project'],
    ['Ch 3 Quiz', 'quiz'],
    ['Pop quizzes', 'quiz'],
    ['Midterm exam', 'test'],
    ['Finals review', 'test'],
    ['Unit Test', 'test'],
    ['Titration Lab', 'lab'],
    ['Lab report', 'lab'],
    ['Discussion 4', 'discussion'],
    ['Read chapter 5', 'reading'],
    ['Cornell notes', 'reading'],
    ['Annotate the poem', 'reading'],
    ['Worksheet 12', 'other'],
    ['', 'other'],
    ['Unit 3 Test Review', 'test'],
    ['Reading Quiz 4', 'quiz'],
    ['Final Project', 'project'],
    ['Final exam', 'test'],
    ['Final draft', 'other'],
    ['Final draft essay', 'essay'],
    ['Final reflection', 'other'],
    ['Final submission', 'other'],
    ['Test corrections', 'other'],
    ['Test correction', 'other'],
  ])('%s -> %s', (title, type) => expect(assignmentType(title)).toBe(type))
  it('matches whole words only', () => {
    expect(assignmentType('Contest prep')).toBe('other')
    expect(assignmentType('Already')).toBe('other')
    expect(assignmentType('Papers')).toBe('other')
    expect(assignmentType('Labeling diagram')).toBe('other')
    expect(assignmentType('Pretest')).toBe('other')
  })
  it('first match wins', () => {
    expect(assignmentType('Quiz on the project')).toBe('project')
    expect(assignmentType('Test lab')).toBe('test')
    expect(assignmentType('Reading quiz')).toBe('quiz')
  })
})

describe('type tables', () => {
  it('lists the eight types with labels', () => {
    expect(ASSIGNMENT_TYPES).toHaveLength(8)
    expect(new Set(ASSIGNMENT_TYPES).size).toBe(8)
    expect(TYPE_LABELS.quiz.plural).toBe('Quizzes')
    expect(TYPE_LABELS.test.plural).toBe('Tests and exams')
    expect(TYPE_LABELS.reading.plural).toBe('Reading and notes')
    expect(TYPE_LABELS.essay.plural).toBe('Essays and papers')
    expect(TYPE_LABELS.other.plural).toBe('Other homework')
    for (const t of ASSIGNMENT_TYPES) expect(TYPE_LABELS[t].singular).toBeTruthy()
  })
  it('maps kinds', () => {
    expect(ASSIGNMENT_TYPES.map(kindForType)).toEqual(['test', 'test', 'homework', 'project', 'project', 'homework', 'homework', 'homework'])
  })
  it('has default minutes', () => {
    expect(Object.fromEntries(ASSIGNMENT_TYPES.map((t) => [t, defaultMinutes(t)]))).toEqual({
      quiz: 45, test: 240, essay: 180, project: 180, lab: 60, discussion: 20, reading: 30, other: 30,
    })
  })
})
