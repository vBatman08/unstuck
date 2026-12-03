import { describe, expect, it } from 'vitest'
import { addOpenDay, shouldOfferBackup, shouldOfferInstall } from './nudgeRules'

describe('nudge rules', () => {
  it('tracks distinct open days', () => {
    expect(addOpenDay(['2026-12-01'], '2026-12-01')).toEqual(['2026-12-01'])
    expect(addOpenDay(['2026-12-01'], '2026-12-02')).toEqual(['2026-12-01', '2026-12-02'])
    expect(addOpenDay(['a', 'b', 'c', 'd', 'e'], 'f')).toEqual(['b', 'c', 'd', 'e', 'f'])
  })
  const base = { taskCount: 1, openDays: 2, standalone: false, dismissed: false }
  it('install needs a task, 2 days, not standalone, not dismissed', () => {
    expect(shouldOfferInstall(base)).toBe(true)
    expect(shouldOfferInstall({ ...base, taskCount: 0 })).toBe(false)
    expect(shouldOfferInstall({ ...base, openDays: 1 })).toBe(false)
    expect(shouldOfferInstall({ ...base, standalone: true })).toBe(false)
    expect(shouldOfferInstall({ ...base, dismissed: true })).toBe(false)
  })
  it('backup needs 5 tasks and 14 days', () => {
    const b = { taskCount: 5, standalone: false, lastBackup: null, today: '2026-12-20' }
    expect(shouldOfferBackup(b)).toBe(true)
    expect(shouldOfferBackup({ ...b, taskCount: 4 })).toBe(false)
    expect(shouldOfferBackup({ ...b, lastBackup: '2026-12-10' })).toBe(false)
    expect(shouldOfferBackup({ ...b, lastBackup: '2026-12-06' })).toBe(true)
    expect(shouldOfferBackup({ ...b, standalone: true })).toBe(false)
  })
})
