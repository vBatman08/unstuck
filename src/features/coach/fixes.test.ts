import { describe, expect, it } from 'vitest'
import { addedTimeText, onDayLabel } from './fixes'

describe('fixes wording', () => {
  it('labels days relative to today', () => {
    expect(onDayLabel('2026-12-02', '2026-12-02')).toBe('today')
    expect(onDayLabel('2026-12-03', '2026-12-02')).toBe('tomorrow')
    expect(onDayLabel('2026-12-06', '2026-12-02')).toBe('on Sun')
    expect(onDayLabel('2026-12-20', '2026-12-02')).toBe('on Sun Dec 20')
  })
  it('writes the toast text', () => {
    expect(addedTimeText(60, '2026-12-06', '2026-12-02')).toBe('Added 1h on Sun')
    expect(addedTimeText(30, '2026-12-02', '2026-12-02')).toBe('Added 30m today')
  })
})
