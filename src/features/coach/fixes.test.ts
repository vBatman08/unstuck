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

import { moreMessagesLabel, splitMessages } from './fixes'

describe('coach disclosure', () => {
  it('shows only the first message and keeps the rest behind the disclosure', () => {
    expect(splitMessages(['a', 'b', 'c'])).toEqual({ first: 'a', rest: ['b', 'c'] })
    expect(splitMessages([])).toEqual({ first: undefined, rest: [] })
  })
  it('max caps the total', () => {
    expect(splitMessages(['a', 'b', 'c'], 2)).toEqual({ first: 'a', rest: ['b'] })
    expect(splitMessages(['a', 'b'], 0)).toEqual({ first: undefined, rest: [] })
  })
  it('words the count', () => {
    expect(moreMessagesLabel(1)).toBe('1 more thing needs attention')
    expect(moreMessagesLabel(2)).toBe('2 more things need attention')
  })
})
