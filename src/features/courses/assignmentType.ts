// What kind of assignment a title is, for class rules and the import walk-through. Pure.
import type { AssignmentType, TaskKind } from '../../types'

export const ASSIGNMENT_TYPES: readonly AssignmentType[] = ['quiz', 'test', 'reading', 'essay', 'project', 'lab', 'discussion', 'other']

const WORDS: readonly [AssignmentType, RegExp][] = [
  ['essay', /\b(essay|paper|dbq)\b/i],
  ['project', /\b(project|presentation|portfolio|poster)\b/i],
  ['quiz', /\b(quiz|quizzes)\b/i],
  ['test', /\b(?:tests?(?!\s+corrections?\b)|exams?|midterm|finals?(?!\s+(?:draft|copy|version|reflection|submission)s?\b))\b/i],
  ['lab', /\b(lab|labs)\b/i],
  ['discussion', /\b(discussion|discussions)\b/i],
  ['reading', /\b(read|reading|readings|notes|annotate|annotations|chapter)\b/i],
]

/** First match wins, in the order essay, project, quiz, test, lab, discussion, reading. */
export function assignmentType(title: string): AssignmentType {
  for (const [type, re] of WORDS) if (re.test(title)) return type
  return 'other'
}

export const TYPE_LABELS: Record<AssignmentType, { plural: string; singular: string }> = {
  quiz: { plural: 'Quizzes', singular: 'Quiz' },
  test: { plural: 'Tests and exams', singular: 'Test or exam' },
  reading: { plural: 'Reading and notes', singular: 'Reading or notes' },
  essay: { plural: 'Essays and papers', singular: 'Essay or paper' },
  project: { plural: 'Projects', singular: 'Project' },
  lab: { plural: 'Labs', singular: 'Lab' },
  discussion: { plural: 'Discussions', singular: 'Discussion' },
  other: { plural: 'Other homework', singular: 'Other' },
}

export function kindForType(type: AssignmentType): TaskKind {
  if (type === 'quiz' || type === 'test') return 'test'
  if (type === 'essay' || type === 'project') return 'project'
  return 'homework'
}

const DEFAULT_MINUTES: Record<AssignmentType, number> = {
  quiz: 45, test: 240, essay: 180, project: 180, lab: 60, discussion: 20, reading: 30, other: 30,
}

export function defaultMinutes(type: AssignmentType): number {
  return DEFAULT_MINUTES[type]
}
