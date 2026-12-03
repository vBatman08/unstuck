import { describe, expect, it } from 'vitest'
import { buildMessages } from '../../engine/messages'
import { computeSchedule } from '../../engine/schedule'
import { normalizeState } from '../../lib/backup'
import { buildBehindState, buildSampleState } from './sampleState'

// A Wednesday, a Saturday and Sundays, so weekday-dependent plans are both exercised.
const DAYS = ['2026-12-02', '2026-12-05', '2026-12-06', '2026-12-12']

describe('sample state', () => {
  for (const today of DAYS) {
    const now = `${today}T08:00`
    it(`is valid and fits with no shortfall (${today})`, () => {
      const s = buildSampleState(today)
      expect(normalizeState(JSON.parse(JSON.stringify(s))).ok).toBe(true)
      expect(s.settings.onboarded).toBe(true)
      expect(s.courses).toHaveLength(6)
      expect(computeSchedule(s, now).totalShortfallMin).toBe(0)
    })
    it(`behind state is valid and raises critical and warn messages (${today})`, () => {
      const s = buildBehindState(today)
      expect(normalizeState(JSON.parse(JSON.stringify(s))).ok).toBe(true)
      const sch = computeSchedule(s, now)
      expect(sch.pushedLast3DaysMin).toBeGreaterThanOrEqual(150)
      const levels = buildMessages(s, sch, now).map((m) => m.level)
      expect(levels).toContain('critical')
      expect(levels).toContain('warn')
      expect(buildMessages(s, sch, now).some((m) => m.id.startsWith(`unfit:${s.tasks[0].id}`))).toBe(true)
    })
  }
  it('is deterministic apart from ids', () => {
    const strip = (s: ReturnType<typeof buildSampleState>) =>
      s.tasks.map((t) => [t.title, t.due, t.chunks.map((c) => c.estMin)])
    expect(strip(buildSampleState('2026-12-02'))).toEqual(strip(buildSampleState('2026-12-02')))
  })
})
