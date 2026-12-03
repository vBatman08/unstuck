// Workload templates: break common school work into chunks with realistic time estimates.
// Pure functions. Estimates are for a high-school / early-college student and lean pessimistic.
import type { Chunk, ISODate, ISODateTime, Task, TaskKind } from '../types'
import { newId } from './time'

export interface TemplateParam {
  key: string
  label: string
  type: 'number' | 'select'
  default: number | string
  min?: number
  max?: number
  step?: number
  unit?: string
  options?: { value: string; label: string }[]
  help?: string
}

export interface Template {
  id: string
  name: string
  description: string
  kind: TaskKind
  params: TemplateParam[]
  /** True for study-for-an-exam templates that make sense in a finals-week bundle. */
  examGroup?: boolean
}

export interface TemplateCtx {
  title?: string
  courseId?: string
  due: ISODateTime
  today: ISODate
}

export interface FinalsExam {
  templateId: string
  params: Record<string, number | string>
  title: string
  courseId?: string
  due: ISODateTime
}

// ---------- Estimate constants (minutes) ----------

/** Longest a normal chunk may be: a focused session before attention drops. */
const MAX_CHUNK = 45

// Essay
const ESSAY_RESEARCH_PER_SOURCE = 30 // finding, skimming and taking notes on one source: 30 min
const ESSAY_OUTLINE = 30 // thesis plus paragraph-level outline: 30 min
const ESSAY_DRAFT_PER_PAGE = 45 // drafting: 45 min per double-spaced page
const ESSAY_REVISE_PASS = 30 // one pass on structure and weak paragraphs: 30 min
const ESSAY_PAGES_PER_REVISE = 5 // one revise pass per 5 pages
const ESSAY_PROOFREAD = 20 // reading aloud for typos and grammar: 20 min
const ESSAY_CITE_BASE = 10 // setting up the works-cited page: 10 min
const ESSAY_CITE_PER_SOURCE = 4 // formatting one citation by hand: 4 min

// Vocab
const VOCAB_LEARN_PER_WORD = 1.5 // learning a new word with its meaning and an example: 1.5 min
const VOCAB_LEARN_MIN = 10 // even a tiny set takes 10 min to settle into
const VOCAB_REVIEW_PER_WORD = 0.3 // flashcard pass over a known word: 0.3 min
const VOCAB_REVIEW_MIN = 5 // shortest review worth sitting down for: 5 min
const VOCAB_REVIEW_MAX = 30 // cumulative reviews stay short: 30 min
const VOCAB_TEST_PER_WORD = 0.4 // self-test, covering the answer and checking: 0.4 min per word
const VOCAB_TEST_MIN = 15 // shortest full self-test: 15 min

// Math final
const MATH_NOTES_PER_UNIT = 30 // rewriting notes and formulas for one unit: 30 min
const MATH_PRACTICE_PER_UNIT = 45 // working a unit's practice problems: 45 min
const MATH_PRACTICE_EXAM = 90 // timed practice exam at full exam length: 90 min
const MATH_MISTAKES = 45 // going over every missed problem and redoing it: 45 min

// Generic exam
const EXAM_REVIEW_PER_CHAPTER = 30 // re-reading notes and highlights for a chapter: 30 min
const EXAM_QUIZ_PER_CHAPTER = 20 // self-quiz on one chapter, then checking: 20 min
const EXAM_MIXED_PER_CHAPTER = 10 // mixed review: 10 min per chapter across all chapters
const EXAM_MIXED_MIN = 30 // mixed review is at least 30 min

// Reading: minutes per page by difficulty
const READ_MIN_PER_PAGE: Record<string, number> = {
  easy: 1.5, // novel or light article: 1.5 min per page
  normal: 2.5, // typical textbook page: 2.5 min per page
  dense: 4, // dense academic or technical text: 4 min per page
}
const READ_CHECK_IN = 0 // no extra time on top of reading itself

// Problem set
const PSET_CHECK = 10 // checking answers and tidying the write-up: 10 min

// Lab report
const LAB_DATA = 40 // organising data into tables and graphs: 40 min
const LAB_PROCEDURE = 20 // writing materials and procedure: 20 min
const LAB_ANALYSIS = 40 // calculations, error analysis and results text: 40 min
const LAB_INTRO = 30 // intro, background and hypothesis: 30 min
const LAB_DISCUSSION_PER_PART = 35 // writing one part of discussion/conclusion: 35 min
const LAB_PAGES_PER_DISCUSSION_PART = 2 // one discussion part per 2 pages of report
const LAB_PROOFREAD = 25 // proofreading, captions, citations: 25 min

// Presentation
const PRES_RESEARCH = 30 // one research session: 30 min
const PRES_MIN_PER_RESEARCH = 5 // one research session per 5 min of talk
const PRES_OUTLINE = 25 // outlining the talk and speaker notes: 25 min
const PRES_SLIDES = 30 // one slide-building session: 30 min
const PRES_MIN_PER_SLIDES = 4 // one slide session per 4 min of talk
const PRES_RUN_FACTOR = 1.3 // first run-throughs run 30% over the target length

// Project
const PROJECT_PLAN = 30 // breaking the project into steps and listing materials: 30 min
const PROJECT_WRAP = 30 // final check, formatting and submitting: 30 min
const PROJECT_SESSION = 40 // aim for 40 min work sessions, under the 45 min cap

// Most minutes of one task planned on a single day. Raised to the longest chunk when needed.
const MAX_PER_DAY: Record<string, number> = {
  essay: 90, // two to three focused sittings of drafting or research
  // vocab: one set plus its review (computed from the chunks, see vocabSetPlusReview)
  'math-final': 90, // a timed practice exam alone is 90 min
  exam: 60, // an hour of review and quizzing, then rest
  reading: 60, // an hour of reading a day before attention drops
  'problem-set': 60, // an hour of problems a day
  'lab-report': 90, // data, analysis and a writing part in one day
  presentation: 60, // an hour a day; a run-through may need more (raised to the longest chunk)
  project: 90, // two work sessions a day
}

// ---------- Template definitions ----------

const num = (
  key: string,
  label: string,
  def: number,
  min: number,
  max: number,
  extra: Partial<TemplateParam> = {},
): TemplateParam => ({ key, label, type: 'number', default: def, min, max, step: 1, ...extra })

export const TEMPLATES: Template[] = [
  {
    id: 'essay',
    name: 'Essay',
    description: 'Research, outline, draft page by page, revise, then proofread and cite.',
    kind: 'project',
    params: [
      num('pages', 'Length', 5, 1, 30, { unit: 'pages', help: 'Double-spaced pages.' }),
      num('sources', 'Sources to use', 4, 0, 20, { unit: 'sources' }),
    ],
  },
  {
    id: 'vocab',
    name: 'Vocabulary test',
    description: 'Learn the words in sets, review everything so far after each set, then a full self-test.',
    kind: 'test',
    examGroup: true,
    params: [
      num('words', 'Words to learn', 100, 5, 600, { unit: 'words' }),
      num('setSize', 'Words per set', 20, 5, 30, { unit: 'words', help: 'Smaller sets are easier to hold in your head.' }),
    ],
  },
  {
    id: 'math-final',
    name: 'Math final',
    description: 'Cumulative review by unit, then two timed practice exams with mistake review.',
    kind: 'test',
    examGroup: true,
    params: [num('units', 'Units covered', 6, 1, 20, { unit: 'units' })],
  },
  {
    id: 'exam',
    name: 'Exam (any subject)',
    description: 'Review and self-quiz each chapter, then mixed review across all of them.',
    kind: 'test',
    examGroup: true,
    params: [num('chapters', 'Chapters covered', 6, 1, 30, { unit: 'chapters' })],
  },
  {
    id: 'reading',
    name: 'Reading',
    description: 'Split a reading assignment into sittings of whole pages.',
    kind: 'homework',
    params: [
      num('pages', 'Pages to read', 30, 1, 500, { unit: 'pages' }),
      {
        key: 'difficulty',
        label: 'How dense is it?',
        type: 'select',
        default: 'normal',
        options: [
          { value: 'easy', label: 'Easy (about 1.5 min per page)' },
          { value: 'normal', label: 'Normal (about 2.5 min per page)' },
          { value: 'dense', label: 'Dense (about 4 min per page)' },
        ],
      },
    ],
  },
  {
    id: 'problem-set',
    name: 'Problem set',
    description: 'Work through problems in sittings, then check your answers.',
    kind: 'homework',
    params: [
      num('problems', 'Number of problems', 10, 1, 100, { unit: 'problems' }),
      num('minEach', 'Minutes per problem', 8, 2, 30, { unit: 'min', help: 'Be pessimistic. Hard ones take longer.' }),
    ],
  },
  {
    id: 'lab-report',
    name: 'Lab report',
    description: 'Data, procedure, analysis, intro, discussion, proofread.',
    kind: 'project',
    params: [num('pages', 'Report length', 3, 1, 15, { unit: 'pages' })],
  },
  {
    id: 'presentation',
    name: 'Presentation',
    description: 'Research, outline, build slides, then two timed run-throughs.',
    kind: 'project',
    params: [num('minutes', 'Talk length', 10, 3, 60, { unit: 'min' })],
  },
  {
    id: 'project',
    name: 'Project (any)',
    description: 'Plan, a series of work sessions, then wrap up and submit.',
    kind: 'project',
    params: [num('hours', 'Total work', 8, 1, 60, { unit: 'hours', help: 'Your honest guess at total hours.' })],
  },
]

// ---------- Helpers ----------

interface Spec {
  title: string
  estMin: number
}

const roundUp5 = (n: number): number => Math.ceil(n / 5) * 5
const roundNearest5 = (n: number): number => Math.max(10, Math.round(n / 5) * 5)
const clampN = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n))

/** Split `total` minutes into the fewest near-equal parts, each at most `max`. */
function splitEven(total: number, max: number): number[] {
  const parts = Math.max(1, Math.ceil(total / max))
  const base = Math.floor(total / parts)
  const rem = total - base * parts
  return Array.from({ length: parts }, (_, i) => base + (i < rem ? 1 : 0))
}

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1)

function findTemplate(id: string): Template {
  const t = TEMPLATES.find((x) => x.id === id)
  if (!t) throw new Error(`Unknown template: ${id}`)
  return t
}

/** Fill in defaults, coerce, clamp numbers to min/max and round to whole steps; reject bad selects. */
function resolveParams(t: Template, params: Record<string, number | string>): Record<string, number | string> {
  const out: Record<string, number | string> = {}
  for (const p of t.params) {
    const raw = params?.[p.key]
    if (p.type === 'select') {
      const ok = p.options?.some((o) => o.value === raw)
      out[p.key] = ok ? (raw as string) : p.default
    } else {
      let n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN
      if (!Number.isFinite(n)) n = p.default as number
      const step = p.step ?? 1
      if (Number.isInteger(step)) n = Math.round(n)
      out[p.key] = clampN(n, p.min ?? -Infinity, p.max ?? Infinity)
    }
  }
  return out
}

// ---------- Builders: resolved params -> chunk specs ----------

function essay(p: Record<string, number | string>): Spec[] {
  const pages = p.pages as number
  const sources = p.sources as number
  const out: Spec[] = []
  for (const k of range(sources)) {
    out.push({ title: `Research source ${k} of ${sources}: find it and take notes`, estMin: ESSAY_RESEARCH_PER_SOURCE })
  }
  out.push({ title: 'Outline: thesis and one line per paragraph', estMin: ESSAY_OUTLINE })
  for (const k of range(pages)) out.push({ title: `Draft page ${k} of ${pages}`, estMin: ESSAY_DRAFT_PER_PAGE })
  const passes = Math.ceil(pages / ESSAY_PAGES_PER_REVISE)
  for (const k of range(passes)) {
    out.push({
      title: passes === 1 ? 'Revise: fix structure and weak paragraphs' : `Revise: pass ${k} of ${passes} on structure and weak paragraphs`,
      estMin: ESSAY_REVISE_PASS,
    })
  }
  out.push({ title: 'Proofread out loud for typos and grammar', estMin: ESSAY_PROOFREAD })
  const cite = splitEven(ESSAY_CITE_BASE + ESSAY_CITE_PER_SOURCE * sources, MAX_CHUNK)
  cite.forEach((m, i) =>
    out.push({
      title: cite.length === 1 ? 'Format citations and works cited' : `Format citations and works cited: part ${i + 1} of ${cite.length}`,
      estMin: m,
    }),
  )
  return out
}

function vocab(p: Record<string, number | string>): Spec[] {
  const words = p.words as number
  const size = p.setSize as number
  const sets = Math.ceil(words / size)
  const out: Spec[] = []
  for (const k of range(sets)) {
    const a = (k - 1) * size + 1
    const b = Math.min(k * size, words)
    const n = b - a + 1
    out.push({
      title: `Learn set ${k} (words ${a}-${b})`,
      estMin: Math.min(MAX_CHUNK, Math.max(VOCAB_LEARN_MIN, roundUp5(n * VOCAB_LEARN_PER_WORD))),
    })
    out.push({
      title: k === 1 ? `Review set 1 (words 1-${b})` : `Review sets 1-${k} (words 1-${b})`,
      estMin: clampN(roundUp5(b * VOCAB_REVIEW_PER_WORD), VOCAB_REVIEW_MIN, VOCAB_REVIEW_MAX),
    })
  }
  const testParts = splitEven(Math.max(VOCAB_TEST_MIN, roundUp5(words * VOCAB_TEST_PER_WORD)), MAX_CHUNK)
  testParts.forEach((m, i) =>
    out.push({
      title:
        testParts.length === 1
          ? `Full self-test on all ${words} words`
          : `Full self-test on all ${words} words: part ${i + 1} of ${testParts.length}`,
      estMin: m,
    }),
  )
  return out
}

function mathFinal(p: Record<string, number | string>): Spec[] {
  const units = p.units as number
  const out: Spec[] = []
  for (const k of range(units)) {
    out.push({ title: `Unit ${k}: rework notes and formulas`, estMin: MATH_NOTES_PER_UNIT })
    out.push({ title: `Unit ${k}: practice problems`, estMin: MATH_PRACTICE_PER_UNIT })
  }
  for (const k of [1, 2]) {
    out.push({ title: `Timed practice exam ${k} (no notes)`, estMin: MATH_PRACTICE_EXAM })
    out.push({ title: `Go over mistakes from practice exam ${k}`, estMin: MATH_MISTAKES })
  }
  return out
}

function exam(p: Record<string, number | string>): Spec[] {
  const chapters = p.chapters as number
  const out: Spec[] = []
  for (const k of range(chapters)) {
    out.push({ title: `Chapter ${k}: review notes and key terms`, estMin: EXAM_REVIEW_PER_CHAPTER })
    out.push({ title: `Chapter ${k}: self-quiz and check answers`, estMin: EXAM_QUIZ_PER_CHAPTER })
  }
  const mixed = splitEven(Math.max(EXAM_MIXED_MIN, chapters * EXAM_MIXED_PER_CHAPTER), MAX_CHUNK)
  mixed.forEach((m, i) => {
    out.push({
      title: mixed.length === 1 ? 'Mixed review: questions from every chapter' : `Mixed review: session ${i + 1} of ${mixed.length}`,
      estMin: m,
    })
  })
  return out
}

function reading(p: Record<string, number | string>): Spec[] {
  const pages = p.pages as number
  const mpp = READ_MIN_PER_PAGE[p.difficulty as string] ?? READ_MIN_PER_PAGE.normal
  const perChunk = Math.max(1, Math.floor(MAX_CHUNK / mpp))
  const out: Spec[] = []
  for (let a = 1; a <= pages; a += perChunk) {
    const b = Math.min(a + perChunk - 1, pages)
    out.push({
      title: a === b ? `Read page ${a} of ${pages}` : `Read pages ${a}-${b} of ${pages}`,
      estMin: Math.ceil((b - a + 1) * mpp) + READ_CHECK_IN,
    })
  }
  return out
}

function problemSet(p: Record<string, number | string>): Spec[] {
  const problems = p.problems as number
  const each = p.minEach as number
  const perChunk = Math.max(1, Math.floor(MAX_CHUNK / each))
  const out: Spec[] = []
  for (let a = 1; a <= problems; a += perChunk) {
    const b = Math.min(a + perChunk - 1, problems)
    out.push({
      title: a === b ? `Do problem ${a} of ${problems}` : `Do problems ${a}-${b} of ${problems}`,
      estMin: (b - a + 1) * each,
    })
  }
  out.push({ title: 'Check answers and tidy the write-up', estMin: PSET_CHECK })
  return out
}

function labReport(p: Record<string, number | string>): Spec[] {
  const pages = p.pages as number
  const parts = Math.ceil(pages / LAB_PAGES_PER_DISCUSSION_PART)
  const out: Spec[] = [
    { title: 'Organize data into tables and graphs', estMin: LAB_DATA },
    { title: 'Write materials and procedure', estMin: LAB_PROCEDURE },
    { title: 'Do calculations and error analysis', estMin: LAB_ANALYSIS },
    { title: 'Write intro, background and hypothesis', estMin: LAB_INTRO },
  ]
  for (const k of range(parts)) {
    out.push({
      title: parts === 1 ? 'Write discussion and conclusion' : `Write discussion and conclusion: part ${k} of ${parts}`,
      estMin: LAB_DISCUSSION_PER_PART,
    })
  }
  out.push({ title: 'Proofread, add figure captions and citations', estMin: LAB_PROOFREAD })
  return out
}

function presentation(p: Record<string, number | string>): Spec[] {
  const minutes = p.minutes as number
  const out: Spec[] = []
  const research = Math.ceil(minutes / PRES_MIN_PER_RESEARCH)
  for (const k of range(research)) {
    out.push({ title: `Research session ${k} of ${research}: gather facts and sources`, estMin: PRES_RESEARCH })
  }
  out.push({ title: 'Outline the talk and write speaker notes', estMin: PRES_OUTLINE })
  const slides = Math.ceil(minutes / PRES_MIN_PER_SLIDES)
  for (const k of range(slides)) {
    out.push({ title: `Build slides: part ${k} of ${slides}`, estMin: PRES_SLIDES })
  }
  const run = roundUp5(minutes * PRES_RUN_FACTOR)
  out.push({ title: `Timed run-through 1 (aim for ${minutes}m)`, estMin: run })
  out.push({ title: `Timed run-through 2 (aim for ${minutes}m)`, estMin: run })
  return out
}

function project(p: Record<string, number | string>): Spec[] {
  const hours = p.hours as number
  const work = Math.max(PROJECT_SESSION, hours * 60 - PROJECT_PLAN - PROJECT_WRAP)
  const sessions = splitEven(work, PROJECT_SESSION)
  const out: Spec[] = [{ title: 'Plan: list the steps and gather materials', estMin: PROJECT_PLAN }]
  sessions.forEach((m, i) => out.push({ title: `Work session ${i + 1} of ${sessions.length}`, estMin: m }))
  out.push({ title: 'Wrap-up: final check, format and submit', estMin: PROJECT_WRAP })
  return out
}

const BUILDERS: Record<string, (p: Record<string, number | string>) => Spec[]> = {
  essay,
  vocab,
  'math-final': mathFinal,
  exam,
  reading,
  'problem-set': problemSet,
  'lab-report': labReport,
  presentation,
  project,
}

/** Vocab: one learn set plus its review (so a set a day, two when there is room). */
function vocabSetPlusReview(specs: Spec[]): number {
  let best = 0
  for (let i = 0; i + 1 < specs.length; i += 2) {
    if (specs[i].title.startsWith('Learn set')) best = Math.max(best, specs[i].estMin + specs[i + 1].estMin)
  }
  return best
}

function maxPerDayFor(templateId: string, specs: Spec[]): number {
  const base = templateId === 'vocab' ? vocabSetPlusReview(specs) : MAX_PER_DAY[templateId]
  return Math.max(base, ...specs.map((s) => s.estMin))
}

function specsFor(templateId: string, params: Record<string, number | string>): { t: Template; specs: Spec[] } {
  const t = findTemplate(templateId)
  // Every chunk is a multiple of 5 minutes (at least 10); the total follows the chunks.
  const specs = BUILDERS[t.id](resolveParams(t, params)).map((s) => ({ ...s, estMin: roundNearest5(s.estMin) }))
  return { t, specs }
}

// ---------- Public API ----------

export function buildFromTemplate(
  templateId: string,
  params: Record<string, number | string>,
  ctx: TemplateCtx,
): Task {
  const { t, specs } = specsFor(templateId, params)
  const chunks: Chunk[] = specs.map((s) => ({ id: newId(), title: s.title, estMin: s.estMin, loggedMin: 0, done: false }))
  return {
    id: newId(),
    title: ctx.title && ctx.title.trim() ? ctx.title : t.name,
    courseId: ctx.courseId,
    kind: t.kind,
    due: ctx.due,
    originalDue: ctx.due,
    chunks,
    source: { type: 'template', templateId: t.id },
    maxPerDayMin: maxPerDayFor(t.id, specs),
    createdOn: ctx.today,
  }
}

/** One task per exam, all sharing one source.groupId. */
export function buildFinalsWeek(exams: FinalsExam[], today: ISODate): Task[] {
  const groupId = newId()
  return exams.map((e) => {
    const task = buildFromTemplate(e.templateId, e.params, {
      title: e.title,
      courseId: e.courseId,
      due: e.due,
      today,
    })
    task.source = { type: 'template', templateId: e.templateId, groupId }
    return task
  })
}

/** Total estimated minutes, for the live preview in the UI. */
export function templateTotalMin(templateId: string, params: Record<string, number | string>): number {
  return specsFor(templateId, params).specs.reduce((sum, s) => sum + s.estMin, 0)
}
