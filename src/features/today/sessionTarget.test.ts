import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Piece } from '../items/pieces'
import { readFocusSession, startSession, writeFocusSession } from './focusSession'
import { endTimerForChunks, endTimerForHomework, sessionMatchesPiece, targetOfPiece } from './sessionTarget'

const piece = (o: Partial<Piece>): Piece => ({
  key: '2026-12-08|c1|2', date: '2026-12-08', kind: 'chunk', chunkId: 'c1', title: 'Essay', minutes: 25,
  partial: false, late: false, chunkRemainingMin: 25, taskLeftMin: 0, ...o,
})

describe('sessionMatchesPiece', () => {
  it('still matches a chunk after the plan reshuffles (new key)', () => {
    const p = piece({})
    const s = startSession(p.key, 'Essay', '25-5', 0, undefined, targetOfPiece(p))
    expect(sessionMatchesPiece(s, piece({ key: '2026-12-08|c1|0' }))).toBe(true)
    expect(sessionMatchesPiece(s, piece({ chunkId: 'c2', key: '2026-12-08|c2|2' }))).toBe(false)
  })
  it('matches homework by class and day', () => {
    const p = piece({ kind: 'homework', chunkId: undefined, courseId: 'k1', key: '2026-12-08|hw:k1|3' })
    const s = startSession(p.key, 'Homework', '25-5', 0, undefined, targetOfPiece(p))
    expect(s.target).toEqual({ kind: 'homework', courseId: 'k1', date: '2026-12-08' })
    expect(sessionMatchesPiece(s, { ...p, key: '2026-12-08|hw:k1|0' })).toBe(true)
    expect(sessionMatchesPiece(s, { ...p, courseId: 'k2' })).toBe(false)
    expect(sessionMatchesPiece(s, { ...p, date: '2026-12-09' })).toBe(false)
  })
  it('falls back to the key for an old session', () => {
    const s = startSession('2026-12-08|c1|2', 'Essay', '25-5', 0)
    expect(sessionMatchesPiece(s, piece({}))).toBe(true)
    expect(sessionMatchesPiece(s, piece({ key: '2026-12-08|c1|0' }))).toBe(false)
  })
})

describe('endTimerForChunks / endTimerForHomework', () => {
  const start = (p: Piece) => writeFocusSession(startSession(p.key, 'x', '25-5', Date.now(), undefined, targetOfPiece(p)))
  const hw = piece({ kind: 'homework', chunkId: undefined, courseId: 'k1', key: '2026-12-08|hw:k1|3' })
  beforeEach(() => {
    const m = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    })
  })
  it('clears a chunk session when its chunk is in the list', () => {
    start(piece({}))
    endTimerForChunks(['c9', 'c1'])
    expect(readFocusSession()).toBeNull()
  })
  it('keeps a chunk session for other chunks or a homework session', () => {
    start(piece({}))
    endTimerForChunks(['c2'])
    expect(readFocusSession()).not.toBeNull()
    start(hw)
    endTimerForChunks(['c1'])
    expect(readFocusSession()).not.toBeNull()
  })
  it('clears a homework session only for the same class and day', () => {
    start(hw)
    endTimerForHomework('k2', '2026-12-08')
    endTimerForHomework('k1', '2026-12-09')
    expect(readFocusSession()).not.toBeNull()
    endTimerForHomework('k1', '2026-12-08')
    expect(readFocusSession()).toBeNull()
  })
})
