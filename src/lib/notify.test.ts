import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Reminder } from '../types'

const rem = (at: string): Reminder => ({ at, title: 't', body: 'b', tag: at } as unknown as Reminder)

describe('scheduleReminders', () => {
  const shown: string[] = []
  beforeEach(() => {
    vi.useFakeTimers()
    shown.length = 0
    const g = globalThis as Record<string, unknown>
    g.window = { addEventListener: () => {}, matchMedia: () => ({ matches: false }), setTimeout: globalThis.setTimeout.bind(globalThis), clearTimeout: globalThis.clearTimeout.bind(globalThis) }
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
      userAgent: 'test',
      serviceWorker: { getRegistration: async () => ({ showNotification: async (t: string) => void shown.push(t) }) },
    } })
    g.Notification = { permission: 'granted' }
    ;(g.window as Record<string, unknown>).Notification = g.Notification
  })
  afterEach(() => {
    vi.useRealTimers()
    const g = globalThis as Record<string, unknown>
    delete (g as { navigator?: unknown }).navigator
    delete g.window
    delete g.Notification
  })

  it('fires on the real clock, not late by the seconds already elapsed in the minute', async () => {
    vi.setSystemTime(new Date(2026, 11, 2, 10, 0, 30))
    vi.resetModules()
    const { scheduleReminders } = await import('./notify')
    expect(scheduleReminders([rem('2026-12-02T10:01')], '2026-12-02T10:00')).toBe(1)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(shown).toEqual(['t'])
  })

  it('drops reminders before the current minute and keeps ones in it', async () => {
    vi.setSystemTime(new Date(2026, 11, 2, 10, 0, 30))
    vi.resetModules()
    const { scheduleReminders } = await import('./notify')
    expect(scheduleReminders([rem('2026-12-01T10:00'), rem('2026-12-02T09:59')], '2026-12-02T10:00')).toBe(0)
    expect(scheduleReminders([rem('2026-12-02T10:00')], '2026-12-02T10:00')).toBe(1)
  })
})
