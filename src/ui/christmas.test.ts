import { describe, expect, it } from 'vitest'
import { CHRISTMAS_FROM, CHRISTMAS_UNTIL, christmasAvailable, effectiveTheme } from './christmas'

const s = (theme: string, christmasOff?: boolean) => ({ theme, christmasOff })

describe('christmasAvailable', () => {
  it('covers 1 to 31 December 2026 only', () => {
    expect(CHRISTMAS_FROM).toBe('2026-12-01')
    expect(CHRISTMAS_UNTIL).toBe('2026-12-31')
    expect(christmasAvailable('2026-11-30')).toBe(false)
    expect(christmasAvailable('2026-12-01')).toBe(true)
    expect(christmasAvailable('2026-12-31T23:59')).toBe(true)
    expect(christmasAvailable('2027-01-01')).toBe(false)
  })
})

describe('effectiveTheme', () => {
  const day = '2026-12-10'
  it('maps each base theme', () => {
    expect(effectiveTheme(s('light'), day, true)).toBe('christmas')
    expect(effectiveTheme(s('paper'), day, true)).toBe('christmas')
    expect(effectiveTheme(s('dark'), day, false)).toBe('christmas-dark')
    expect(effectiveTheme(s('dusk'), day, false)).toBe('christmas-dark')
    expect(effectiveTheme(s('forest'), day, false)).toBe('christmas-dark')
  })
  it('follows the device for auto', () => {
    expect(effectiveTheme(s('auto'), day, false)).toBe('christmas')
    expect(effectiveTheme(s('auto'), day, true)).toBe('christmas-dark')
  })
  it('keeps the own theme when off, high contrast, or out of season', () => {
    expect(effectiveTheme(s('dark', true), day, true)).toBe('dark')
    expect(effectiveTheme(s('high-contrast'), day, true)).toBe('high-contrast')
    expect(effectiveTheme(s('paper'), '2026-11-30', false)).toBe('paper')
    expect(effectiveTheme(s('auto'), '2027-01-01T10:00', true)).toBe('auto')
  })
})
