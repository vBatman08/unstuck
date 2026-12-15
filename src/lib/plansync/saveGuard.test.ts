import { describe, expect, it } from 'vitest'
import { SYNC_KEY } from './key'
import { saveWithSyncFallback } from './saveGuard'

function limited(max: number, start: Record<string, string> = {}) {
  const m = new Map(Object.entries(start))
  const used = () => [...m.values()].reduce((n, v) => n + v.length, 0)
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (used() - (m.get(k)?.length ?? 0) + v.length > max) throw new Error('QuotaExceededError')
      m.set(k, v)
    },
    removeItem: (k: string) => void m.delete(k),
  }
}

describe('saveWithSyncFallback', () => {
  it('saves normally', () => {
    const s = limited(100)
    expect(saveWithSyncFallback(s, 'plan', 'x'.repeat(50))).toBe('saved')
  })
  it('drops the sync record to make room, then saves the plan', () => {
    const s = limited(100, { [SYNC_KEY]: 'r'.repeat(80) })
    expect(saveWithSyncFallback(s, 'plan', 'x'.repeat(50))).toBe('syncStopped')
    expect(s.m.has(SYNC_KEY)).toBe(false)
    expect(s.m.get('plan')).toHaveLength(50)
  })
  it('fails quietly when there was no record to drop', () => {
    const s = limited(10)
    expect(saveWithSyncFallback(s, 'plan', 'x'.repeat(50))).toBe('failed')
  })
})
