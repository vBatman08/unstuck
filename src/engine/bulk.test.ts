import { describe, expect, it } from 'vitest'
import { applyEarlyDueRule, chunksForEstimate, defaultEstimate, shiftDue } from './bulk'
import type { EarlyDueRule } from '../types'

const rule: EarlyDueRule = { enabled: true, cutoff: '09:00', moveTo: '21:00' }

describe('applyEarlyDueRule', () => {
  it('moves a due time before the cutoff to the evening before', () => {
    expect(applyEarlyDueRule('2026-12-10T08:30', rule)).toBe('2026-12-09T21:00')
  })
  it('leaves exactly-the-cutoff and later times alone', () => {
    expect(applyEarlyDueRule('2026-12-10T09:00', rule)).toBe('2026-12-10T09:00')
    expect(applyEarlyDueRule('2026-12-10T23:59', rule)).toBe('2026-12-10T23:59')
  })
  it('crosses month and year boundaries', () => {
    expect(applyEarlyDueRule('2026-03-01T00:00', rule)).toBe('2026-02-28T21:00')
    expect(applyEarlyDueRule('2027-01-01T07:00', rule)).toBe('2026-12-31T21:00')
  })
})

describe('shiftDue', () => {
  it('shifts earlier by days with positive amounts, keeping time', () => {
    expect(shiftDue('2026-12-10T14:30', 2, 'days')).toBe('2026-12-08T14:30')
  })
  it('shifts later with negative amounts', () => {
    expect(shiftDue('2026-12-10T14:30', -3, 'days')).toBe('2026-12-13T14:30')
  })
  it('handles month and year boundaries', () => {
    expect(shiftDue('2026-03-01T10:00', 1, 'days')).toBe('2026-02-28T10:00')
    expect(shiftDue('2027-01-01T10:00', 1, 'days')).toBe('2026-12-31T10:00')
    expect(shiftDue('2026-12-31T10:00', -1, 'days')).toBe('2027-01-01T10:00')
  })
  it('shifts by hours across midnight', () => {
    expect(shiftDue('2026-12-10T01:30', 3, 'hours')).toBe('2026-12-09T22:30')
    expect(shiftDue('2026-12-31T23:00', -2, 'hours')).toBe('2027-01-01T01:00')
    expect(shiftDue('2026-12-10T12:00', 0.5, 'hours')).toBe('2026-12-10T11:30')
  })
})

describe('defaultEstimate', () => {
  it('returns the fixed estimates', () => {
    expect(defaultEstimate('homework')).toBe(30)
    expect(defaultEstimate('project')).toBe(180)
    expect(defaultEstimate('test')).toBe(240)
  })
})

describe('chunksForEstimate', () => {
  it('gives short homework one chunk titled with the task', () => {
    const c = chunksForEstimate('Ch 3 problems', 'homework', 60)
    expect(c).toHaveLength(1)
    expect(c[0]).toMatchObject({ title: 'Ch 3 problems', estMin: 60, loggedMin: 0, done: false })
  })
  it('splits long homework into Part i of N', () => {
    const c = chunksForEstimate('Reading', 'homework', 120)
    expect(c.map((x) => x.title)).toEqual(['Part 1 of 3', 'Part 2 of 3', 'Part 3 of 3'])
    expect(c.map((x) => x.estMin)).toEqual([40, 40, 40])
  })
  it('titles project chunks', () => {
    const c = chunksForEstimate('Essay', 'project', 180)
    expect(c.map((x) => x.title)).toEqual([
      'Plan and outline',
      'Work session 2 of 4',
      'Work session 3 of 4',
      'Work session 4 of 4',
    ])
  })
  it('titles test chunks', () => {
    const c = chunksForEstimate('Calc final', 'test', 240)
    expect(c).toHaveLength(6)
    expect(c[0].title).toBe('Review 1 of 6')
    expect(c[5].title).toBe('Review 6 of 6')
  })
  it('keeps small non-homework estimates as a single chunk', () => {
    const c = chunksForEstimate('Quiz', 'test', 10)
    expect(c).toHaveLength(1)
    expect(c[0].estMin).toBe(10)
  })
  it('gives every chunk a unique id', () => {
    const ids = chunksForEstimate('X', 'test', 600).map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('always sums exactly to the estimate, with pieces of 15-45 minutes', () => {
    for (const kind of ['homework', 'project', 'test'] as const) {
      for (let est = 5; est <= 600; est++) {
        const c = chunksForEstimate('T', kind, est)
        expect(c.reduce((s, x) => s + x.estMin, 0)).toBe(est)
        if (kind === 'homework' && est <= 60) {
          expect(c).toHaveLength(1)
          continue
        }
        for (const x of c) {
          expect(x.estMin).toBeLessThanOrEqual(45)
          if (est >= 15) expect(x.estMin).toBeGreaterThanOrEqual(15)
        }
      }
    }
  })
})
