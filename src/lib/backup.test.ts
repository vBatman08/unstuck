import { describe, expect, it } from 'vitest'
import { exportBackup, parseBackup } from './backup'
import { initialState } from '../engine/initial'
import type { AppState } from '../types'

const sample = (): AppState => ({
  ...initialState(),
  courses: [{ id: 'c1', name: 'Econ', color: 1, dailyHomeworkMin: 30, homeworkDays: [1, 2] }],
  tasks: [{
    id: 't1', title: 'Essay', courseId: 'c1', kind: 'project', due: '2026-12-10T09:00', originalDue: '2026-12-10T09:00',
    chunks: [{ id: 'a', title: 'Plan', estMin: 60, loggedMin: 10, done: false }],
    source: { type: 'manual' }, createdOn: '2026-12-01',
  }],
  dayBlocks: { '2026-12-02': [{ id: 'b1', date: '2026-12-02', start: '19:00', minutes: 60 }] },
  weeklyBlocks: [{ id: 'w1', weekday: 1, start: '18:00', minutes: 60 }],
  workLog: [{ date: '2026-12-01', minutes: 10, chunkId: 'a' }],
})

describe('backup', () => {
  it('exports the wrapper shape', () => {
    const j = JSON.parse(exportBackup(sample(), '2026-12-02T10:00'))
    expect(j).toMatchObject({ app: 'unstuck', version: 1, exportedAt: '2026-12-02T10:00' })
    expect(j.state.tasks).toHaveLength(1)
  })
  it('round-trips', () => {
    const s = sample()
    const r = parseBackup(exportBackup(s, '2026-12-02T10:00'))
    expect(r).toEqual({ ok: true, state: s })
  })
  it('rejects non-JSON', () => {
    const r = parseBackup('hello')
    expect(r.ok).toBe(false)
  })
  it('rejects files from another app or version', () => {
    expect(parseBackup(JSON.stringify({ app: 'other', version: 1, state: {} })).ok).toBe(false)
    expect(parseBackup(JSON.stringify({ app: 'unstuck', version: 2, state: {} })).ok).toBe(false)
  })
  it('rejects a bad schemaVersion', () => {
    const r = parseBackup(JSON.stringify({ app: 'unstuck', version: 1, exportedAt: 'x', state: { ...sample(), schemaVersion: 9 } }))
    expect(r.ok).toBe(false)
  })
  it('names the damaged item', () => {
    const s = sample() as unknown as { tasks: Record<string, unknown>[] }
    s.tasks[0].due = 'tomorrow'
    const r = parseBackup(JSON.stringify({ app: 'unstuck', version: 1, exportedAt: 'x', state: s }))
    expect(r).toMatchObject({ ok: false })
    expect(!r.ok && r.error).toContain('Task number 1')
  })
  it('fills in missing settings keys with defaults', () => {
    const s = sample() as unknown as { settings: Record<string, unknown> }
    s.settings = { theme: 'dark', reminders: { blockStart: false } }
    const r = parseBackup(JSON.stringify({ app: 'unstuck', version: 1, exportedAt: 'x', state: s }))
    expect(r.ok && r.state.settings).toMatchObject({
      theme: 'dark', sounds: false, reminders: { blockStart: false, fallingBehind: true },
      earlyDueRule: { enabled: false },
    })
  })
  it('rejects a missing section', () => {
    const { workLog: _w, ...rest } = sample()
    const r = parseBackup(JSON.stringify({ app: 'unstuck', version: 1, exportedAt: 'x', state: rest }))
    expect(!r.ok && r.error).toContain('logged work')
  })
  it('rebuilds loggedMin from the work log', () => {
    const s = sample()
    s.workLog = []
    s.tasks[0].chunks[0].loggedMin = 99
    const r = parseBackup(exportBackup(s, '2026-12-02T10:00'))
    expect(r.ok && r.state.tasks[0].chunks[0].loggedMin).toBe(0)
  })
  it('keeps importNames on classes, cleaned up', () => {
    const s = sample()
    s.courses[0].importNames = ['AP Econ-1-S1-Lee']
    const r = parseBackup(exportBackup(s, '2026-12-02T10:00'))
    expect(r).toEqual({ ok: true, state: s })
    const dirty = JSON.parse(exportBackup(s, '2026-12-02T10:00'))
    dirty.state.courses[0].importNames = [' A ', 'A', 3, '', ...Array.from({ length: 30 }, (_, i) => `n${i}`)]
    const out = parseBackup(JSON.stringify(dirty))
    expect(out.ok && out.state.courses[0].importNames).toHaveLength(20)
    expect(out.ok && out.state.courses[0].importNames?.slice(0, 2)).toEqual(['A', 'n0'])
    dirty.state.courses[0].importNames = 'nope'
    const bad = parseBackup(JSON.stringify(dirty))
    expect(bad.ok && 'importNames' in bad.state.courses[0]).toBe(false)
  })
  it('keeps and cleans prepRules and noPrep', () => {
    const s = sample()
    s.courses[0].prepRules = [{ id: 'r1', type: 'quiz', minutes: 0 }, { id: 'r2', word: 'vocab', minutes: 15 }]
    s.tasks[0].cut = true
    s.tasks[0].noPrep = true
    expect(parseBackup(exportBackup(s, '2026-12-02T10:00'))).toEqual({ ok: true, state: s })
    const dirty = JSON.parse(exportBackup(s, '2026-12-02T10:00'))
    dirty.state.courses[0].prepRules = [
      { id: 'a', type: 'quiz', word: 'x', minutes: 5 },
      { id: 'b', word: '  vocab  ', minutes: 10 },
      { id: 'c', type: 'bogus', minutes: 10 },
      { id: 'd', type: 'lab', minutes: 1.5 },
      { id: 'e', type: 'lab', minutes: 601 },
      'junk',
    ]
    const out = parseBackup(JSON.stringify(dirty))
    expect(out.ok && out.state.courses[0].prepRules).toEqual([{ id: 'b', word: 'vocab', minutes: 10 }])
    dirty.state.courses[0].prepRules = [{ id: 'a', type: 'quiz', word: 'x', minutes: 5 }]
    const none = parseBackup(JSON.stringify(dirty))
    expect(none.ok && 'prepRules' in none.state.courses[0]).toBe(false)
    dirty.state.courses[0].prepRules = 'nope'
    const bad = parseBackup(JSON.stringify(dirty))
    expect(bad.ok && 'prepRules' in bad.state.courses[0]).toBe(false)
  })
  it('keeps noPrep only on a cut task where it is true', () => {
    const s = sample()
    const j = JSON.parse(exportBackup(s, '2026-12-02T10:00'))
    j.state.tasks[0].noPrep = true
    const notCut = parseBackup(JSON.stringify(j))
    expect(notCut.ok && 'noPrep' in notCut.state.tasks[0]).toBe(false)
    j.state.tasks[0].cut = true
    j.state.tasks[0].noPrep = 'yes'
    const junk = parseBackup(JSON.stringify(j))
    expect(junk.ok && 'noPrep' in junk.state.tasks[0]).toBe(false)
    j.state.tasks[0].noPrep = false
    const f = parseBackup(JSON.parse(JSON.stringify(j)) && JSON.stringify(j))
    expect(f.ok && 'noPrep' in f.state.tasks[0]).toBe(false)
  })
})

describe('Revision 8 settings on load', () => {
  const load = (settings: Record<string, unknown>) => {
    const r = parseBackup(exportBackup({ ...sample(), settings: { ...sample().settings, ...settings } as AppState['settings'] }, '2026-12-02T10:00'))
    if (!r.ok) throw new Error(r.error)
    return r.state.settings
  }
  it('keeps well-formed values', () => {
    const s = load({ freePeriod: { off: true, time: '10:30', answered: '2026-12-02' }, focusRhythm: '45-10', recapTime: '19:00', reminders: { blockStart: true, fallingBehind: false, recap: false } })
    expect(s.freePeriod).toEqual({ off: true, time: '10:30', answered: '2026-12-02' })
    expect(s.focusRhythm).toBe('45-10')
    expect(s.recapTime).toBe('19:00')
    expect(s.reminders.recap).toBe(false)
  })
  it('drops anything else', () => {
    const s = load({ freePeriod: { off: 'yes', time: '10am', answered: 'today', extra: 1 }, focusRhythm: '90-5', recapTime: '8:30pm', reminders: { blockStart: true, fallingBehind: true, recap: 'no' } })
    expect(s.freePeriod).toBeUndefined()
    expect(s.focusRhythm).toBeUndefined()
    expect(s.recapTime).toBeUndefined()
    expect('recap' in s.reminders).toBe(false)
  })
  it('keeps the good fields of a half-good freePeriod', () => {
    expect(load({ freePeriod: { off: true, time: 'bad' } }).freePeriod).toEqual({ off: true })
  })
})
