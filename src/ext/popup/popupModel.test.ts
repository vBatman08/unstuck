import { describe, expect, it } from 'vitest'
import { initialState } from '../../engine/initial'
import type { AppState, CoachMessage, Schedule } from '../../types'
import { buildPopupModel, doneLine, earlierLine, emptyText, SETUP_TEXT } from './popupModel'

const NOW = '2026-12-04T10:00'
const noDays = { days: [] } as unknown as Schedule

const onboarded = (over: Partial<AppState> = {}): AppState => {
  const s = initialState()
  return { ...s, ...over, settings: { ...s.settings, onboarded: true } }
}

const msg = (level: CoachMessage['level']): CoachMessage => ({ id: 'm', level, text: 'Too much planned.', actions: [] })

describe('popup model', () => {
  it('asks to set up when not onboarded', () => {
    const s = initialState()
    const m = buildPopupModel({ ...s, settings: { ...s.settings, onboarded: false } }, noDays, [], NOW)
    expect(m).toEqual({ kind: 'setup', message: SETUP_TEXT })
  })

  it('never renders blank when there is no plan for today', () => {
    const m = buildPopupModel(onboarded(), noDays, [], NOW)
    expect(m.kind).toBe('plan')
    if (m.kind === 'plan') {
      expect(m.pieces).toEqual([])
      expect(m.emptyText).toBe('No work time set for today.')
      expect(m.heading).toContain('Today')
    }
  })

  it('says the day is closed', () => {
    const m = buildPopupModel(onboarded({ endedDay: '2026-12-04' }), noDays, [], NOW)
    if (m.kind === 'plan') expect(m.emptyText).toBe('Today is closed. What was left moved to your next free time.')
  })

  it('only surfaces warn and critical coach messages', () => {
    const w = buildPopupModel(onboarded(), noDays, [msg('warn')], NOW)
    const c = buildPopupModel(onboarded(), noDays, [msg('critical')], NOW)
    const a = buildPopupModel(onboarded(), noDays, [msg('ahead')], NOW)
    if (w.kind === 'plan' && c.kind === 'plan' && a.kind === 'plan') {
      expect(w.warning).toBe('Too much planned.')
      expect(c.warning).toBe('Too much planned.')
      expect(a.warning).toBeUndefined()
    }
  })

  it('picks empty wording by state', () => {
    expect(emptyText({ ended: true, hasBlocks: true })).toMatch(/closed/)
    expect(emptyText({ ended: false, hasBlocks: false })).toBe('No work time set for today.')
    expect(emptyText({ ended: false, hasBlocks: true })).toBe('Nothing left for today. Add time to work ahead.')
  })

  it('formats the count lines', () => {
    expect(earlierLine(2)).toBe('2 earlier homework not checked off')
    expect(doneLine(3)).toBe('3 done today')
  })
})
