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

  it('shows one notification when the queue is rebuilt with the same tag later', async () => {
    vi.setSystemTime(new Date(2026, 11, 2, 15, 55, 0))
    vi.resetModules()
    const { scheduleReminders } = await import('./notify')
    const mk = (at: string): Reminder => ({ at, title: 't', body: 'b', tag: 'block:x' } as unknown as Reminder)
    scheduleReminders([mk('2026-12-02T15:55')], '2026-12-02T15:55')
    await vi.advanceTimersByTimeAsync(0)
    vi.setSystemTime(new Date(2026, 11, 2, 15, 56, 0))
    scheduleReminders([mk('2026-12-02T16:00')], '2026-12-02T15:56')
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(shown).toEqual(['t'])
  })

  it('remembers a shown tag across a page reload (sessionStorage), and survives broken storage', async () => {
    const store = new Map<string, string>()
    const g = globalThis as Record<string, unknown>
    g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) }
    vi.setSystemTime(new Date(2026, 11, 2, 15, 55, 0))
    vi.resetModules()
    const mk = (at: string): Reminder => ({ at, title: 't', body: 'b', tag: 'block:x' } as unknown as Reminder)
    let mod = await import('./notify')
    mod.scheduleReminders([mk('2026-12-02T15:55')], '2026-12-02T15:55')
    await vi.advanceTimersByTimeAsync(0)
    expect(shown).toEqual(['t'])
    expect(JSON.parse(store.get('unstuck:fired') ?? '{}')['block:x']).toBeTypeOf('number')
    // reload at 15:57: fresh module, same sessionStorage
    vi.setSystemTime(new Date(2026, 11, 2, 15, 57, 0))
    vi.resetModules()
    mod = await import('./notify')
    mod.scheduleReminders([mk('2026-12-02T16:00')], '2026-12-02T15:57')
    await vi.advanceTimersByTimeAsync(4 * 60_000)
    expect(shown).toEqual(['t'])
    // corrupt or throwing storage never throws and falls back to memory
    store.set('unstuck:fired', '{not json')
    vi.resetModules()
    mod = await import('./notify')
    mod.scheduleReminders([mk('2026-12-02T16:10')], '2026-12-02T16:00')
    await vi.advanceTimersByTimeAsync(11 * 60_000)
    expect(shown).toEqual(['t', 't'])
    g.sessionStorage = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } }
    vi.resetModules()
    mod = await import('./notify')
    mod.scheduleReminders([mk('2026-12-02T16:20')], '2026-12-02T16:11')
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(shown).toEqual(['t', 't', 't'])
    delete g.sessionStorage
  })
})
