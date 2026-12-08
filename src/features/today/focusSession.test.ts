import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  FOCUS_KEY,
  clearFocusSession,
  focusReminders,
  parseSession,
  prefillMinutes,
  pauseSession,
  phaseAt,
  readFocusSession,
  resumeSession,
  sessionLine,
  startSession,
  writeFocusSession,
} from './focusSession'

const T0 = new Date(2026, 11, 8, 10, 0, 0).getTime()
const min = (n: number) => n * 60000
const at = (s: ReturnType<typeof startSession>, m: number, sec = 0) => phaseAt(s, T0 + min(m) + sec * 1000)

describe('phaseAt', () => {
  const s = startSession('k', 'Essay', '25-5', T0)
  it('starts in work', () => {
    expect(at(s, 0)).toEqual({ phase: 'work', leftSec: 1500, workSec: 0, paused: false })
    expect(at(s, 10)).toMatchObject({ phase: 'work', leftSec: 900, workSec: 600 })
  })
  it('breaks after 25 minutes and never counts break time', () => {
    expect(at(s, 25)).toMatchObject({ phase: 'break', leftSec: 300, workSec: 1500 })
    expect(at(s, 27, 30)).toMatchObject({ phase: 'break', leftSec: 150, workSec: 1500 })
  })
  it('alternates across cycles', () => {
    expect(at(s, 30)).toMatchObject({ phase: 'work', leftSec: 1500, workSec: 1500 })
    expect(at(s, 55)).toMatchObject({ phase: 'break', workSec: 3000 })
    expect(at(s, 60)).toMatchObject({ phase: 'work', leftSec: 1500, workSec: 3000 })
    expect(at(s, 100)).toMatchObject({ phase: 'work', leftSec: 900, workSec: 5100 })
  })
  it('45 / 10', () => {
    const t = startSession('k', 'x', '45-10', T0)
    expect(at(t, 45)).toMatchObject({ phase: 'break', leftSec: 600, workSec: 2700 })
    expect(at(t, 55)).toMatchObject({ phase: 'work', leftSec: 2700 })
  })
  it('pause and resume leave out the paused time', () => {
    const p = pauseSession(s, T0 + min(10))
    expect(phaseAt(p, T0 + min(40))).toMatchObject({ phase: 'work', workSec: 600, leftSec: 900, paused: true })
    expect(pauseSession(p, T0 + min(20)).pausedAt).toBe(T0 + min(10))
    const r = resumeSession(p, T0 + min(40))
    expect(r.pausedAt).toBeUndefined()
    expect(r.pausedMs).toBe(min(30))
    expect(phaseAt(r, T0 + min(55))).toMatchObject({ phase: 'break', leftSec: 300, workSec: 1500, paused: false })
  })
  it('caps work at 3 hours', () => {
    const n = startSession('k', 'x', 'none', T0)
    expect(phaseAt(n, T0 + min(240))).toMatchObject({ workSec: 10800, leftSec: 0 })
    expect(at(s, 600).workSec).toBe(10800)
  })
  it('no breaks: only work, time spent', () => {
    const n = startSession('k', 'x', 'none', T0)
    expect(phaseAt(n, T0 + min(90))).toEqual({ phase: 'work', leftSec: 0, workSec: 5400, paused: false })
  })
  it('mini sessions count down and have no breaks', () => {
    const m = startSession('focus|c', 'x', '25-5', T0, 15)
    expect(at(m, 5)).toMatchObject({ phase: 'work', leftSec: 600, workSec: 300 })
    expect(at(m, 20)).toMatchObject({ phase: 'work', leftSec: 0, workSec: 1200 })
  })
})

describe('focusReminders', () => {
  const s = startSession('k', 'Essay', '25-5', T0)
  it('lists the next six phase changes with times and words', () => {
    const r = focusReminders(s, T0)
    expect(r).toHaveLength(6)
    expect(r.map((x) => x.at)).toEqual([
      '2026-12-08T10:25',
      '2026-12-08T10:30',
      '2026-12-08T10:55',
      '2026-12-08T11:00',
      '2026-12-08T11:25',
      '2026-12-08T11:30',
    ])
    expect(r[0]).toEqual({ at: '2026-12-08T10:25', kind: 'focus', tag: `focus:${T0}:0`, title: 'Break. 5 minutes.', body: 'Essay', url: '#/today' })
    expect(r[1]).toMatchObject({ tag: `focus:${T0}:1`, title: 'Back to it.' })
  })
  it('skips changes already passed and keeps tags stable', () => {
    const r = focusReminders(s, T0 + min(26))
    expect(r[0]).toMatchObject({ tag: `focus:${T0}:1`, at: '2026-12-08T10:30' })
  })
  it('rounds up to the minute and uses the break length', () => {
    const t = startSession('k', 'x', '45-10', T0 + 20000)
    expect(focusReminders(t, T0 + 20000)[0]).toMatchObject({ at: '2026-12-08T10:46', title: 'Break. 10 minutes.' })
  })
  it('counts pauses', () => {
    const r = resumeSession(pauseSession(s, T0 + min(10)), T0 + min(20))
    expect(focusReminders(r, T0 + min(20))[0].at).toBe('2026-12-08T10:35')
  })
  it('is empty for null, paused, no breaks and mini sessions', () => {
    expect(focusReminders(null, T0)).toEqual([])
    expect(focusReminders(pauseSession(s, T0), T0)).toEqual([])
    expect(focusReminders(startSession('k', 'x', 'none', T0), T0)).toEqual([])
    expect(focusReminders(startSession('k', 'x', '25-5', T0, 15), T0)).toEqual([])
  })
})

describe('focusReminders cap', () => {
  it('stops at the 3-hour work cap', () => {
    const r = focusReminders(startSession('k', 'x', '25-5', T0), T0)
    expect(r).toHaveLength(6)
    const late = focusReminders(startSession('k', 'x', '25-5', T0), T0 + min(160))
    // boundaries up to 175 minutes of work only: 175 (break), 180 of wall time later is not listed
    expect(late.length).toBeLessThan(6)
    expect(late.every((x) => x.at <= '2026-12-08T13:30')).toBe(true)
    expect(focusReminders(startSession('k', 'x', '25-5', T0), T0 + min(600))).toEqual([])
  })
  it('gives each session its own tags', () => {
    const a = focusReminders(startSession('k', 'x', '25-5', T0), T0)[0].tag
    const b = focusReminders(startSession('k', 'x', '25-5', T0 + 1000), T0 + 1000)[0].tag
    expect(a).not.toBe(b)
  })
})

describe('prefillMinutes', () => {
  it('offers the timer unless it ran far past the plan', () => {
    expect(prefillMinutes(50, 20)).toEqual({ minutes: 50, clamped: false })
    expect(prefillMinutes(51, 20)).toEqual({ minutes: 20, clamped: true })
    expect(prefillMinutes(120, 60)).toEqual({ minutes: 120, clamped: false })
    expect(prefillMinutes(121, 60)).toEqual({ minutes: 60, clamped: true })
  })
})

describe('sessionLine', () => {
  const s = startSession('k', 'Essay', '25-5', T0)
  it('says what is going on', () => {
    expect(sessionLine(s, T0 + min(10))).toBe('Essay · 15:00 to break')
    expect(sessionLine(s, T0 + min(26))).toBe('Essay · break, 4:00 left')
    expect(sessionLine(pauseSession(s, T0), T0 + 5000)).toBe('Essay · paused')
    expect(sessionLine(startSession('k', 'Essay', 'none', T0), T0 + min(3))).toBe('Essay · 3:00')
  })
})

describe('parsing and storage', () => {
  beforeEach(() => {
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
  })
  const good = { v: 1, pieceKey: 'k', title: 'T', rhythm: '45-10', startedMs: T0, pausedMs: 0 }
  it('accepts a good session and repairs small problems', () => {
    expect(parseSession(JSON.stringify(good), T0)).toEqual(good)
    expect(parseSession(JSON.stringify({ ...good, rhythm: 'weird', title: 4, pausedMs: -3 }), T0)).toMatchObject({
      rhythm: '25-5',
      title: 'Focus',
      pausedMs: 0,
    })
  })
  it('treats junk as no session', () => {
    for (const x of [null, '', 'nope', '[]', '5', JSON.stringify({ ...good, v: 2 }), JSON.stringify({ ...good, startedMs: 'x' }), JSON.stringify({ ...good, pieceKey: 1 })]) {
      expect(parseSession(x, T0)).toBeNull()
    }
  })
  it('a session older than 12 hours is gone', () => {
    expect(parseSession(JSON.stringify(good), T0 + 12 * 3600000 - 1)).not.toBeNull()
    expect(parseSession(JSON.stringify(good), T0 + 12 * 3600000 + 1)).toBeNull()
  })
  it('keeps a valid target and drops a bad one; old sessions still parse', () => {
    const t = { kind: 'homework', courseId: 'c1', date: '2026-12-08' }
    expect(parseSession(JSON.stringify({ ...good, target: t }), T0)?.target).toEqual(t)
    expect(parseSession(JSON.stringify({ ...good, target: { kind: 'chunk' } }), T0)?.target).toBeUndefined()
    expect(parseSession(JSON.stringify(good), T0)?.target).toBeUndefined()
  })
  it('reads, writes and clears', () => {
    const s = startSession('k', 'T', '25-5', Date.now())
    writeFocusSession(s)
    expect(localStorage.getItem(FOCUS_KEY)).toContain('"pieceKey":"k"')
    expect(readFocusSession()).toEqual(s)
    clearFocusSession()
    expect(readFocusSession()).toBeNull()
  })
})
