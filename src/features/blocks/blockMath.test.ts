import { describe, expect, it } from 'vitest'
import { PRESETS, checkBlock, fmtRange, presetAdditions } from './blockMath'

describe('blockMath', () => {
  it('formats a range', () => {
    expect(fmtRange({ start: '16:00', minutes: 120 })).toBe('4:00pm-6:00pm')
  })
  it('rejects end before start', () => {
    expect(checkBlock([], '18:00', '16:00').ok).toBe(false)
  })
  it('rejects overlap but allows touching and ignores own id', () => {
    const others = [{ id: 'a', start: '16:00', minutes: 120 }]
    expect(checkBlock(others, '17:00', '19:00').ok).toBe(false)
    expect(checkBlock(others, '18:00', '19:00')).toEqual({ ok: true, start: '18:00', minutes: 60 })
    expect(checkBlock(others, '17:00', '19:00', 'a').ok).toBe(true)
  })
  it('presets skip identical or overlapping blocks', () => {
    const existing = [{ id: 'x', weekday: 1, start: '16:00', minutes: 120 }]
    const adds = presetAdditions(existing, PRESETS[0])
    expect(adds.map((a) => a.weekday)).toEqual([2, 3, 4, 5])
    expect(presetAdditions(existing, PRESETS[2])).toHaveLength(2)
  })
})
