import { describe, expect, it } from 'vitest'
import { INTERVAL_MS, MIN, dueHourly, dueOnOpen, msUntilNext, relativeTime, utcDay } from './schedule'

const T = 1_800_000_000_000

describe('check timing', () => {
  it('checks on open when never checked or over 30 minutes ago', () => {
    expect(dueOnOpen(undefined, T)).toBe(true)
    expect(dueOnOpen(T - 31 * MIN, T)).toBe(true)
    expect(dueOnOpen(T - 30 * MIN, T)).toBe(false)
    expect(dueOnOpen(T - 5 * MIN, T)).toBe(false)
  })
  it('checks hourly at 60 minutes or more', () => {
    expect(dueHourly(undefined, T)).toBe(true)
    expect(dueHourly(T - 59 * MIN, T)).toBe(false)
    expect(dueHourly(T - 60 * MIN, T)).toBe(true)
  })
  it('counts down to the next check', () => {
    expect(msUntilNext(undefined, T)).toBe(0)
    expect(msUntilNext(T - 20 * MIN, T)).toBe(40 * MIN)
    expect(msUntilNext(T - 2 * INTERVAL_MS, T)).toBe(0)
  })
  it('names the UTC day', () => {
    expect(utcDay(Date.UTC(2030, 0, 2, 23, 59))).toBe('2030-01-02')
  })
})

describe('relativeTime', () => {
  it('reads plainly', () => {
    expect(relativeTime(T, T + 20_000)).toBe('just now')
    expect(relativeTime(T, T + MIN)).toBe('1 minute ago')
    expect(relativeTime(T, T + 12 * MIN)).toBe('12 minutes ago')
    expect(relativeTime(T, T + 60 * MIN)).toBe('1 hour ago')
    expect(relativeTime(T, T + 3 * 60 * MIN)).toBe('3 hours ago')
    expect(relativeTime(T, T + 24 * 60 * MIN)).toBe('yesterday')
    expect(relativeTime(T, T + 5 * 24 * 60 * MIN)).toBe('5 days ago')
    expect(relativeTime(T + 10, T)).toBe('just now')
  })
})
