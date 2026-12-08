import { describe, expect, it } from 'vitest'
import { initialState } from '../../engine/initial'
import type { AppState } from '../../types'
import { checkFreeTime, settingsAfterUndo, shouldShowFreePeriod, startingTime, undoDayStep } from './freePeriod'

const MON = '2026-12-07'
const SAT = '2026-12-12'
const base = (): AppState => initialState()

describe('shouldShowFreePeriod', () => {
  it('shows on a school day by default', () => expect(shouldShowFreePeriod(base(), MON)).toBe(true))
  it('hides on Saturday and Sunday', () => {
    expect(shouldShowFreePeriod(base(), SAT)).toBe(false)
    expect(shouldShowFreePeriod(base(), '2026-12-13')).toBe(false)
  })
  it('hides when off, answered today, or the day is ended', () => {
    const s = base()
    expect(shouldShowFreePeriod({ ...s, settings: { ...s.settings, freePeriod: { off: true } } }, MON)).toBe(false)
    expect(shouldShowFreePeriod({ ...s, settings: { ...s.settings, freePeriod: { answered: MON } } }, MON)).toBe(false)
    expect(shouldShowFreePeriod({ ...s, endedDay: MON }, MON)).toBe(false)
  })
  it('shows again the day after it was answered', () => {
    const s = base()
    expect(shouldShowFreePeriod({ ...s, settings: { ...s.settings, freePeriod: { answered: MON } } }, '2026-12-08')).toBe(true)
  })
})

describe('startingTime', () => {
  it('is 10:00 until a time is remembered', () => {
    expect(startingTime(base())).toBe('10:00')
    const s = base()
    expect(startingTime({ ...s, settings: { ...s.settings, freePeriod: { time: '11:15' } } })).toBe('11:15')
  })
})

describe('checkFreeTime', () => {
  const withBlock = (): AppState => ({ ...base(), dayBlocks: { [MON]: [{ id: 'b', date: MON, start: '15:00', minutes: 60 }] } })
  it('accepts a free time in the future', () => expect(checkFreeTime(withBlock(), MON, '09:00', '10:00')).toBe('ok'))
  it('accepts starting right now', () => expect(checkFreeTime(base(), MON, '10:00', '10:00')).toBe('ok'))
  it('rejects a time already over', () => expect(checkFreeTime(base(), MON, '10:30', '10:00')).toBe('passed'))
  it('rejects overlap with a study time', () => {
    expect(checkFreeTime(withBlock(), MON, '09:00', '14:30')).toBe('overlap')
    expect(checkFreeTime(withBlock(), MON, '09:00', '15:30')).toBe('overlap')
  })
  it('allows back-to-back times', () => {
    expect(checkFreeTime(withBlock(), MON, '09:00', '13:55')).toBe('ok')
    expect(checkFreeTime(withBlock(), MON, '09:00', '16:00')).toBe('ok')
  })
  it('uses the usual weekly times when the day has none of its own', () => {
    const s: AppState = { ...base(), weeklyBlocks: [{ id: 'w', weekday: 1, start: '10:00', minutes: 30 }] }
    expect(checkFreeTime(s, MON, '08:00', '10:15')).toBe('overlap')
  })
  it('rejects a time that cannot hold 65 minutes', () => expect(checkFreeTime(base(), MON, '08:00', '23:30')).toBe('toolate'))
})

describe('end of day', () => {
  it('allows 22:54 and rejects 22:55 (day ends 23:59)', () => {
    expect(checkFreeTime(base(), MON, '08:00', '22:54')).toBe('ok')
    expect(checkFreeTime(base(), MON, '08:00', '22:55')).toBe('toolate')
  })
})

describe('undo', () => {
  const withDay = (own: { id: string; start: string; minutes: number }[]): AppState => ({
    ...base(),
    weeklyBlocks: [{ id: 'w1', weekday: 1, start: '16:00', minutes: 60 }],
    dayBlocks: { [MON]: own.map((b) => ({ ...b, date: MON })) as AppState['dayBlocks'][string] },
  })
  const usual = { id: 'w:w1:' + MON, start: '16:00', minutes: 60 }
  const fp = { id: 'fp', start: '10:00', minutes: 65 }
  it('resets when removing the free period leaves exactly the usual times', () => {
    expect(undoDayStep(withDay([fp, usual]), MON, 'fp')).toBe('reset')
  })
  it('only removes when another block was made longer', () => {
    expect(undoDayStep(withDay([fp, { ...usual, minutes: 75 }]), MON, 'fp')).toBe('remove')
  })
  it('only removes when an extra block was added', () => {
    expect(undoDayStep(withDay([fp, usual, { id: 'x', start: '18:00', minutes: 20 }]), MON, 'fp')).toBe('remove')
  })
  it('restores the earlier settings but keeps the chosen time', () => {
    expect(settingsAfterUndo(undefined, '11:00')).toEqual({ time: '11:00' })
    expect(settingsAfterUndo({ time: '10:00', answered: '2026-12-04' }, '11:00')).toEqual({ time: '11:00', answered: '2026-12-04' })
    expect(settingsAfterUndo({ off: undefined }, '11:00').answered).toBeUndefined()
  })
})
