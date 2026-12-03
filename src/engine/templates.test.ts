import { describe, expect, it } from 'vitest'
import {
  TEMPLATES,
  buildFinalsWeek,
  buildFromTemplate,
  templateTotalMin,
  type FinalsExam,
} from './templates'

const today = '2026-12-02'
const due = '2026-12-10T09:00'
const ctx = { due, today }
const timed = /timed|run-through/i

describe('template kinds and chunk sizes', () => {
  it('maps template ids to task kinds', () => {
    const want: Record<string, string> = {
      essay: 'project',
      'lab-report': 'project',
      presentation: 'project',
      project: 'project',
      'math-final': 'test',
      exam: 'test',
      vocab: 'test',
      reading: 'homework',
      'problem-set': 'homework',
    }
    for (const t of TEMPLATES) {
      expect(t.kind).toBe(want[t.id])
      expect(buildFromTemplate(t.id, {}, ctx).kind).toBe(want[t.id])
    }
  })

  it('every chunk is a multiple of 5 minutes and the total matches', () => {
    const sets: Array<Record<string, number | string>> = [
      {},
      { pages: 7, sources: 3, words: 77, setSize: 13, units: 5, chapters: 7, problems: 11, minEach: 7, minutes: 13, hours: 7 },
      { pages: 1, sources: 0, words: 5, setSize: 5, units: 1, chapters: 1, problems: 1, minEach: 2, minutes: 3, hours: 1, difficulty: 'easy' },
      { pages: 33, sources: 9, words: 333, setSize: 17, units: 9, chapters: 13, problems: 37, minEach: 13, minutes: 47, hours: 13, difficulty: 'dense' },
    ]
    for (const t of TEMPLATES) {
      for (const p of sets) {
        const task = buildFromTemplate(t.id, p, ctx)
        for (const c of task.chunks) {
          expect(c.estMin % 5).toBe(0)
          expect(c.estMin).toBeGreaterThanOrEqual(10)
        }
        expect(task.chunks.reduce((n, c) => n + c.estMin, 0)).toBe(templateTotalMin(t.id, p))
      }
    }
  })
})

describe('templates', () => {
  it('ships the nine expected templates', () => {
    expect(TEMPLATES.map((t) => t.id).sort()).toEqual(
      ['essay', 'exam', 'lab-report', 'math-final', 'presentation', 'problem-set', 'project', 'reading', 'vocab'].sort(),
    )
  })

  for (const t of TEMPLATES) {
    describe(t.id, () => {
      it('builds with defaults', () => {
        const task = buildFromTemplate(t.id, {}, ctx)
        expect(task.chunks.length).toBeGreaterThan(0)
        expect(task.kind).toBe(t.kind)
        expect(task.title).toBe(t.name)
        expect(task.due).toBe(due)
        expect(task.originalDue).toBe(due)
        expect(task.createdOn).toBe(today)
        expect(task.source).toEqual({ type: 'template', templateId: t.id })
        for (const c of task.chunks) {
          expect(c.loggedMin).toBe(0)
          expect(c.done).toBe(false)
        }
      })

      it('chunk sum equals templateTotalMin', () => {
        const task = buildFromTemplate(t.id, {}, ctx)
        const sum = task.chunks.reduce((s, c) => s + c.estMin, 0)
        expect(sum).toBe(templateTotalMin(t.id, {}))
      })

      it('respects the 45 min cap except timed work, at defaults and extremes', () => {
        for (const mode of ['default', 'min', 'max'] as const) {
          const params: Record<string, number | string> = {}
          for (const p of t.params) {
            if (p.type === 'number' && mode !== 'default') params[p.key] = mode === 'min' ? p.min! : p.max!
          }
          const task = buildFromTemplate(t.id, params, ctx)
          for (const c of task.chunks) {
            expect(c.estMin).toBeGreaterThan(0)
            if (!timed.test(c.title)) expect(c.estMin, c.title).toBeLessThanOrEqual(45)
          }
        }
      })

      it('sets maxPerDayMin at least as long as its longest chunk, at defaults and extremes', () => {
        for (const mode of ['default', 'min', 'max'] as const) {
          const params: Record<string, number | string> = {}
          for (const p of t.params) {
            if (p.type === 'number' && mode !== 'default') params[p.key] = mode === 'min' ? p.min! : p.max!
          }
          const task = buildFromTemplate(t.id, params, ctx)
          const longest = Math.max(...task.chunks.map((c) => c.estMin))
          expect(task.maxPerDayMin, `${t.id} ${mode}`).toBeGreaterThanOrEqual(longest)
        }
      })

      it('has clean titles and unique ids', () => {
        const task = buildFromTemplate(t.id, {}, ctx)
        const ids = [task.id, ...task.chunks.map((c) => c.id)]
        expect(new Set(ids).size).toBe(ids.length)
        for (const c of task.chunks) expect(c.title).not.toMatch(/undefined|NaN/)
      })
    })
  }

  it('maxPerDayMin base limits per template', () => {
    const lim = (id: string, params: Record<string, number | string> = {}) => buildFromTemplate(id, params, ctx).maxPerDayMin
    expect(lim('essay')).toBe(90)
    expect(lim('math-final')).toBe(90)
    expect(lim('exam')).toBe(60)
    expect(lim('reading')).toBe(60)
    expect(lim('problem-set')).toBe(60)
    expect(lim('lab-report')).toBe(90)
    expect(lim('project')).toBe(90)
    expect(lim('presentation', { minutes: 10 })).toBe(60)
    expect(lim('presentation', { minutes: 60 })).toBe(80) // run-through is 80m, so the limit is raised to it
  })

  it('vocab maxPerDayMin is one set plus its review', () => {
    // 100 words in sets of 20: learn 30 + review 30 (capped) = 60; later sets review at most 30
    const task = buildFromTemplate('vocab', { words: 100, setSize: 20 }, ctx)
    const pairs = [0, 2, 4, 6, 8].map((i) => task.chunks[i].estMin + task.chunks[i + 1].estMin)
    expect(task.maxPerDayMin).toBe(Math.max(...pairs))
  })

  it('uses ctx title and course', () => {
    const task = buildFromTemplate('essay', {}, { ...ctx, title: 'Hamlet essay', courseId: 'c1' })
    expect(task.title).toBe('Hamlet essay')
    expect(task.courseId).toBe('c1')
  })

  it('essay: concrete titles and counts', () => {
    const task = buildFromTemplate('essay', { pages: 5, sources: 3 }, ctx)
    const titles = task.chunks.map((c) => c.title)
    expect(titles).toContain('Draft page 2 of 5')
    expect(titles.filter((x) => x.startsWith('Research source')).length).toBe(3)
    expect(titles.filter((x) => x.startsWith('Draft page')).length).toBe(5)
  })

  it('vocab: 50 words in sets of 20 gives sets 1-20, 21-40, 41-50 with labelled reviews', () => {
    const task = buildFromTemplate('vocab', { words: 50, setSize: 20 }, ctx)
    const titles = task.chunks.map((c) => c.title)
    expect(titles).toEqual([
      'Learn set 1 (words 1-20)',
      'Review set 1 (words 1-20)',
      'Learn set 2 (words 21-40)',
      'Review sets 1-2 (words 1-40)',
      'Learn set 3 (words 41-50)',
      'Review sets 1-3 (words 1-50)',
      'Full self-test on all 50 words',
    ])
  })

  it('math-final: two timed exams each followed by mistake review', () => {
    const task = buildFromTemplate('math-final', { units: 3 }, ctx)
    const titles = task.chunks.map((c) => c.title)
    expect(titles.slice(0, 2)).toEqual(['Unit 1: rework notes and formulas', 'Unit 1: practice problems'])
    expect(titles.slice(-4)).toEqual([
      'Timed practice exam 1 (no notes)',
      'Go over mistakes from practice exam 1',
      'Timed practice exam 2 (no notes)',
      'Go over mistakes from practice exam 2',
    ])
    expect(titles.length).toBe(3 * 2 + 4)
  })

  it('reading: difficulty changes minutes per page and chunks are whole pages', () => {
    const easy = templateTotalMin('reading', { pages: 60, difficulty: 'easy' })
    const dense = templateTotalMin('reading', { pages: 60, difficulty: 'dense' })
    expect(dense).toBeGreaterThan(easy)
    const task = buildFromTemplate('reading', { pages: 25, difficulty: 'dense' }, ctx)
    expect(task.chunks.map((c) => c.title)).toEqual([
      'Read pages 1-11 of 25',
      'Read pages 12-22 of 25',
      'Read pages 23-25 of 25',
    ])
  })

  it('problem-set: chunks cover every problem', () => {
    const task = buildFromTemplate('problem-set', { problems: 12, minEach: 10 }, ctx)
    expect(task.chunks.map((c) => c.title).slice(0, 3)).toEqual([
      'Do problems 1-4 of 12',
      'Do problems 5-8 of 12',
      'Do problems 9-12 of 12',
    ])
  })

  it('presentation: two timed run-throughs may exceed 45m', () => {
    const task = buildFromTemplate('presentation', { minutes: 40 }, ctx)
    const runs = task.chunks.filter((c) => /run-through/.test(c.title))
    expect(runs.length).toBe(2)
    expect(runs[0].estMin).toBeGreaterThan(45)
  })

  it('project: scales with hours', () => {
    expect(templateTotalMin('project', { hours: 20 })).toBeGreaterThan(templateTotalMin('project', { hours: 5 }))
  })

  it('clamps params to min/max and fills defaults', () => {
    const big = buildFromTemplate('essay', { pages: 9999, sources: -5 }, ctx)
    expect(big.chunks.filter((c) => c.title.startsWith('Draft page')).length).toBe(30)
    expect(big.chunks.filter((c) => c.title.startsWith('Research source')).length).toBe(0)
    const small = buildFromTemplate('essay', { pages: 0 }, ctx)
    expect(small.chunks.filter((c) => c.title.startsWith('Draft page')).length).toBe(1)
    expect(small.chunks.filter((c) => c.title.startsWith('Research source')).length).toBe(4)
    expect(templateTotalMin('essay', { pages: 'abc' as unknown as number })).toBe(templateTotalMin('essay', {}))
    expect(templateTotalMin('reading', { difficulty: 'bogus' })).toBe(templateTotalMin('reading', {}))
  })

  it('throws on unknown template id', () => {
    expect(() => buildFromTemplate('nope', {}, ctx)).toThrow()
    expect(() => templateTotalMin('nope', {})).toThrow()
  })

  it('finals week shares a groupId and keeps each exam due', () => {
    const exams: FinalsExam[] = [
      { templateId: 'math-final', params: { units: 4 }, title: 'Calc final', courseId: 'c1', due: '2026-12-15T09:00' },
      { templateId: 'vocab', params: { words: 60 }, title: 'Spanish vocab', due: '2026-12-16T13:00' },
      { templateId: 'exam', params: {}, title: 'Bio final', due: '2026-12-17T08:30' },
    ]
    const tasks = buildFinalsWeek(exams, today)
    expect(tasks.length).toBe(3)
    const gid = tasks[0].source.groupId
    expect(gid).toBeTruthy()
    tasks.forEach((t, i) => {
      expect(t.source.groupId).toBe(gid)
      expect(t.source.type).toBe('template')
      expect(t.source.templateId).toBe(exams[i].templateId)
      expect(t.due).toBe(exams[i].due)
      expect(t.originalDue).toBe(exams[i].due)
      expect(t.title).toBe(exams[i].title)
    })
    expect(tasks[0].courseId).toBe('c1')
    const ids = tasks.flatMap((t) => [t.id, ...t.chunks.map((c) => c.id)])
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('vocab self-test keeps the 0.4 min/word assumption for large sets, split into chunks of at most 45', () => {
    const task = buildFromTemplate('vocab', { words: 600, setSize: 30 }, ctx)
    const tests = task.chunks.filter((c) => c.title.startsWith('Full self-test'))
    expect(tests.length).toBeGreaterThan(1)
    expect(tests.reduce((a, c) => a + c.estMin, 0)).toBe(240)
    for (const c of tests) expect(c.estMin).toBeLessThanOrEqual(45)
  })

  it('essay citations keep the 4 min/source assumption for many sources', () => {
    const task = buildFromTemplate('essay', { pages: 1, sources: 20 }, ctx)
    const cites = task.chunks.filter((c) => c.title.startsWith('Format citations'))
    expect(cites.length).toBeGreaterThan(1)
    expect(cites.reduce((a, c) => a + c.estMin, 0)).toBe(90)
    for (const c of cites) expect(c.estMin).toBeLessThanOrEqual(45)
    expect(templateTotalMin('essay', { pages: 1, sources: 20 })).toBe(task.chunks.reduce((a, c) => a + c.estMin, 0))
  })
})
