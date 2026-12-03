// Sample plans for "Show me with sample data" and for testing the warnings.
// Pure and deterministic given `today` (task and chunk ids come from newId()).
import { initialState } from '../../engine/initial'
import { buildFromTemplate } from '../../engine/templates'
import { addDays, newId } from '../../engine/time'
import type { AppState, Course, ISODate, Task, WeeklyBlock } from '../../types'

const SCHOOL_DAYS = [1, 2, 3, 4, 5]

const COURSES: Course[] = [
  { id: 'demo-econ', name: 'Economics', color: 0, dailyHomeworkMin: 20, homeworkDays: SCHOOL_DAYS },
  { id: 'demo-spanish', name: 'Spanish', color: 1, dailyHomeworkMin: 20, homeworkDays: SCHOOL_DAYS },
  { id: 'demo-calc', name: 'Calculus', color: 2, dailyHomeworkMin: 20, homeworkDays: SCHOOL_DAYS },
  { id: 'demo-english', name: 'English', color: 3, dailyHomeworkMin: 20, homeworkDays: SCHOOL_DAYS },
  { id: 'demo-history', name: 'History', color: 4, dailyHomeworkMin: 20, homeworkDays: SCHOOL_DAYS },
  { id: 'demo-bio', name: 'Biology', color: 5, dailyHomeworkMin: 20, homeworkDays: SCHOOL_DAYS },
]

function weekly(): WeeklyBlock[] {
  const out: WeeklyBlock[] = []
  const add = (weekday: number, start: string, minutes: number) =>
    out.push({ id: newId(), weekday, start, minutes })
  for (const d of SCHOOL_DAYS) {
    add(d, '16:00', 120)
    add(d, '19:00', 120)
  }
  add(6, '10:00', 120)
  add(0, '10:00', 120)
  add(0, '14:00', 120)
  add(0, '19:00', 120)
  return out
}

function tasks(today: ISODate, econHours: number, econDays: number): Task[] {
  const t = (
    template: string,
    params: Record<string, number | string>,
    title: string,
    courseId: string,
    days: number,
    time: string,
  ) => buildFromTemplate(template, params, { title, courseId, due: `${addDays(today, days)}T${time}`, today })
  return [
    t('project', { hours: econHours }, 'Economics project', 'demo-econ', econDays, '17:00'),
    t('vocab', { words: 287, setSize: 30 }, 'Spanish vocab final (287 words)', 'demo-spanish', 16, '09:00'),
    t('math-final', { units: 3 }, 'Calculus final', 'demo-calc', 14, '09:00'),
    t('essay', { pages: 2, sources: 2 }, 'English final essay', 'demo-english', 12, '09:00'),
    t('essay', { pages: 3, sources: 2 }, 'History final essay', 'demo-history', 15, '09:00'),
    t('exam', { chapters: 3 }, 'Biology unit test', 'demo-bio', 6, '10:00'),
  ]
}

function base(today: ISODate, econHours: number, econDays: number): AppState {
  const s = initialState()
  return {
    ...s,
    courses: COURSES.map((c) => ({ ...c, homeworkDays: [...c.homeworkDays] })),
    tasks: tasks(today, econHours, econDays),
    weeklyBlocks: weekly(),
    lastRolloverDate: today,
    settings: { ...s.settings, onboarded: true },
  }
}

/** A realistic finals fortnight starting today. */
export function buildSampleState(today: ISODate): AppState {
  return base(today, 4, 9)
}

/** The same plan, three days of pushed work and a project that no longer fits. */
export function buildBehindState(today: ISODate): AppState {
  const s = base(today, 10, 3)
  const spanish = s.tasks[1]
  return {
    ...s,
    pushLog: [
      { date: addDays(today, -3), minutes: 60, chunkId: spanish.chunks[0].id, reason: 'rollover' },
      { date: addDays(today, -2), minutes: 90, chunkId: spanish.chunks[0].id, reason: 'rollover' },
      { date: addDays(today, -1), minutes: 90, chunkId: spanish.chunks[1].id, reason: 'rollover' },
    ],
  }
}
