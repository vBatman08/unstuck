import { describe, expect, it } from 'vitest'
import { clearMovedToday, movedToday, setMovedToday, stillPlanned } from './moved'

describe('movedToday', () => {
  it('holds minutes for one date and clears', () => {
    setMovedToday('2026-12-07', 200)
    expect(movedToday('2026-12-07')).toBe(200)
    expect(movedToday('2026-12-08')).toBe(0)
    clearMovedToday()
    expect(movedToday('2026-12-07')).toBe(0)
  })
  it('holds nothing for zero minutes', () => {
    setMovedToday('2026-12-07', 0)
    expect(movedToday('2026-12-07')).toBe(0)
  })
  it('reads still-planned minutes for a date', () => {
    expect(stillPlanned([{ date: '2026-12-07', plannedMin: 90 }], '2026-12-07')).toBe(90)
    expect(stillPlanned([], '2026-12-07')).toBe(0)
  })
})
