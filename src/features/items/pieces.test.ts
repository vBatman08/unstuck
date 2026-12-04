import { describe, expect, it } from 'vitest'
import type { Allocation, AppState, PlannedBlock } from '../../types'
import { initialState } from '../../engine/initial'
import {
  buildPiece,
  flattenAllocations,
  isBehindClock,
  pieceEnd,
  pieceFromChunk,
  pieceName,
  planCheckOff,
  planCheckOffAll,
  plannedMinForTask,
  shouldFinishChunk,
} from './pieces'

function fixture(): AppState {
  const s = initialState()
  return {
    ...s,
    courses: [{ id: 'c1', name: 'Econ', color: 3, dailyHomeworkMin: 30, homeworkDays: [1] }],
    tasks: [
      {
        id: 't1',
        title: 'Essay',
        courseId: 'c1',
        kind: 'project',
        due: '2026-12-10T09:00',
        originalDue: '2026-12-10T09:00',
        chunks: [
          { id: 'k1', title: 'Outline', estMin: 60, loggedMin: 15, done: false },
          { id: 'k2', title: 'Draft', estMin: 90, loggedMin: 0, done: false },
        ],
        source: { type: 'manual' },
        createdOn: '2026-12-01',
      },
    ],
  }
}

const alloc = (over: Partial<Allocation>): Allocation => ({
  kind: 'chunk',
  taskId: 't1',
  chunkId: 'k1',
  minutes: 45,
  partial: false,
  start: '19:00',
  ...over,
})

describe('pieces', () => {
  it('describes a chunk allocation', () => {
    const p = buildPiece(fixture(), alloc({}), '2026-12-02')!
    expect(p.title).toBe('Essay')
    expect(p.chunkTitle).toBe('Outline')
    expect(p.end).toBe('19:45')
    expect(p.chunkRemainingMin).toBe(45)
    expect(p.taskLeftMin).toBe(90)
    expect(p.courseName).toBe('Econ')
    expect(pieceName(p)).toBe('Essay, Outline')
  })

  it('describes homework and drops stale allocations', () => {
    const s = fixture()
    const hw = buildPiece(s, { kind: 'homework', courseId: 'c1', minutes: 30, partial: false, start: '18:00' }, '2026-12-02')!
    expect(hw.title).toBe('Homework')
    expect(pieceName(hw)).toBe('Econ homework')
    expect(buildPiece(s, alloc({ chunkId: 'gone' }), '2026-12-02')).toBeUndefined()
    expect(buildPiece(s, { kind: 'homework', courseId: 'nope', minutes: 5, partial: false, start: '18:00' }, '2026-12-02')).toBeUndefined()
  })

  it('opens a chunk on its own with a capped number of minutes', () => {
    const s = fixture()
    expect(pieceFromChunk(s, 'k2', 15, '2026-12-02')!.minutes).toBe(15)
    expect(pieceFromChunk(s, 'k2', 15, '2026-12-02')!.partial).toBe(true)
    expect(pieceFromChunk(s, 'k1', 120, '2026-12-02')!.minutes).toBe(45)
    expect(pieceFromChunk(s, 'zzz', 15, '2026-12-02')).toBeUndefined()
  })

  it('caps the clock at the end of the day', () => {
    expect(pieceEnd('23:30', 60)).toBe('23:59')
  })

  it('knows when a piece is behind the clock, today only', () => {
    const p = buildPiece(fixture(), alloc({}), '2026-12-02')!
    expect(isBehindClock(p, '2026-12-02', '2026-12-02T19:45')).toBe(true)
    expect(isBehindClock(p, '2026-12-02', '2026-12-02T19:30')).toBe(false)
    const future = buildPiece(fixture(), alloc({}), '2026-12-03')!
    expect(isBehindClock(future, '2026-12-02', '2026-12-02T23:00')).toBe(false)
  })

  it('plans check-offs: whole chunk, part of a chunk, homework', () => {
    const s = fixture()
    const whole = buildPiece(s, alloc({}), '2026-12-04')!
    expect(planCheckOff(whole, '2026-12-02')).toEqual({ type: 'completeChunk', chunkId: 'k1', date: '2026-12-02' })
    const part = buildPiece(s, alloc({ partial: true, minutes: 30 }), '2026-12-02')!
    expect(planCheckOff(part, '2026-12-02')).toEqual({ type: 'logChunkTime', chunkId: 'k1', minutes: 30, date: '2026-12-02' })
    const hw = buildPiece(s, { kind: 'homework', courseId: 'c1', minutes: 30, partial: false, start: '18:00' }, '2026-12-03')!
    expect(planCheckOff(hw, '2026-12-02')).toEqual({ type: 'completeHomework', courseId: 'c1', date: '2026-12-03', minutes: 30 })
  })

  it('sums two homework blocks of one class on one day', () => {
    const s = fixture()
    const a = buildPiece(s, { kind: 'homework', courseId: 'c1', minutes: 30, partial: false, start: '18:00' }, '2026-12-03')!
    const b = buildPiece(s, { kind: 'homework', courseId: 'c1', minutes: 15, partial: false, start: '20:00' }, '2026-12-03')!
    expect(planCheckOffAll([a, b], '2026-12-02')).toEqual([{ courseId: 'c1', date: '2026-12-03', minutes: 45 }])
  })

  it('finishes the chunk only when the minutes cover what is left', () => {
    const part = buildPiece(fixture(), alloc({ partial: true, minutes: 15 }), '2026-12-02')!
    expect(shouldFinishChunk(part, 15)).toBe(false)
    expect(shouldFinishChunk(part, 45)).toBe(true)
  })

  it('orders allocations by clock and sums a task', () => {
    const blocks = [
      { allocations: [alloc({ start: '20:00', minutes: 15 }), alloc({ start: '19:00', minutes: 30 })] },
      { allocations: [alloc({ start: '08:00', minutes: 10, taskId: 't2' })] },
    ] as unknown as PlannedBlock[]
    expect(flattenAllocations(blocks).map((a) => a.start)).toEqual(['08:00', '19:00', '20:00'])
    expect(plannedMinForTask(blocks, 't1')).toBe(45)
  })
})

import { fmtShortDate, pieceMeta, pieceRowTitle } from './pieces'
import type { Piece } from './pieces'

describe('pieceMeta', () => {
  const base: Piece = {
    key: 'k', date: '2026-12-02', kind: 'chunk', title: 'Essay', minutes: 30, partial: false,
    start: '19:00', end: '19:30', due: '2026-12-08T10:00', late: false, chunkRemainingMin: 30, taskLeftMin: 0,
  }
  it('gives clock range, length and finish-by date', () => {
    expect(pieceMeta(base)).toEqual({ range: '7:00pm-7:30pm', length: '30m', finishBy: 'finish by Dec 8', wasDue: undefined, left: undefined })
  })
  it('says was due instead of finish by when late', () => {
    const m = pieceMeta({ ...base, late: true })
    expect(m.finishBy).toBeUndefined()
    expect(m.wasDue).toBe('was due Dec 8')
  })
  it('shows what is left in the task only for partial pieces', () => {
    expect(pieceMeta({ ...base, partial: true, taskLeftMin: 170 }).left).toBe('2h 50m left in task')
    expect(pieceMeta({ ...base, partial: false, taskLeftMin: 170 }).left).toBeUndefined()
  })
  it('works without a clock range or due date', () => {
    expect(pieceMeta({ ...base, start: undefined, end: undefined, due: undefined })).toMatchObject({ range: undefined, length: '30m', finishBy: undefined })
  })
  it('formats a short date', () => {
    expect(fmtShortDate('2026-12-08')).toBe('Dec 8')
  })
})

describe('pieceRowTitle', () => {
  const base = { key: 'k', date: '2026-12-02', kind: 'chunk', title: 'Biology unit test', minutes: 30, partial: false, late: false, chunkRemainingMin: 30, taskLeftMin: 0 } as Piece
  it('joins task and chunk title with a colon, skipping a repeat', () => {
    expect(pieceRowTitle({ ...base, chunkTitle: 'Chapter 1 review' })).toBe('Biology unit test: Chapter 1 review')
    expect(pieceRowTitle({ ...base, chunkTitle: 'Biology unit test' })).toBe('Biology unit test')
  })
  it('says Homework for homework', () => {
    expect(pieceRowTitle({ ...base, kind: 'homework', title: 'Homework' })).toBe('Homework')
  })
})
