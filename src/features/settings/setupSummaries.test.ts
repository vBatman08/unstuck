import { describe, expect, it } from 'vitest'
import { dueRuleSummary, fmtLongDate, importSummary, macStateLine, macSummary, supportSummary, syncedAgo } from './setupSummaries'

describe('dueRuleSummary', () => {
  it('says what the rule does when on', () => {
    expect(dueRuleSummary({ enabled: true, cutoff: '09:00', moveTo: '21:00' })).toBe('due before 9:00am counts as 9:00pm the night before')
  })
  it('says what happens when off', () => {
    expect(dueRuleSummary({ enabled: false, cutoff: '09:00', moveTo: '21:00' })).toBe('off · early-morning deadlines stay as they are')
  })
})

describe('importSummary', () => {
  it('is unset with nothing', () => {
    expect(importSummary(0, 0, 0)).toEqual({ set: false, unused: false, text: 'nothing imported yet' })
  })
  it('joins non-zero parts with singular/plural', () => {
    expect(importSummary(1, 12, 1).text).toBe('12 Canvas assignments · 1 busy time')
    expect(importSummary(1, 1, 0).text).toBe('1 Canvas assignment')
  })
  it('falls back to saved links', () => {
    expect(importSummary(2, 0, 0)).toEqual({ set: true, unused: false, text: '2 saved links' })
  })
})

describe('importSummary with tasks added by hand', () => {
  it('is "not used", not unset, when tasks exist but nothing was imported', () => {
    expect(importSummary(0, 0, 0, 4)).toEqual({ set: false, unused: true, text: 'not used' })
  })
  it('imports still win over hand-added tasks', () => {
    expect(importSummary(0, 3, 0, 5).set).toBe(true)
  })
})

describe('supportSummary', () => {
  it('covers the three states', () => {
    expect(supportSummary('2027-12-03', true, true)).toBe('Supporter until Dec 3, 2027')
    expect(supportSummary('2099-12-31', true, true, true)).toBe('Owner account')
    expect(supportSummary(null, true, false)).toBe('signed in')
    expect(supportSummary(null, false, false)).toBe('optional')
    expect(fmtLongDate('2027-01-15')).toBe('Jan 15, 2027')
  })
})

describe('importSummary with Canvas connected', () => {
  it('counts a connected Canvas as set up', () => {
    expect(importSummary(0, 0, 0, 0, true)).toEqual({ set: true, unused: false, text: 'Canvas connected' })
    expect(importSummary(0, 3, 1, 5, true).text).toBe('Canvas connected · 3 Canvas assignments · 1 busy time')
  })
})

describe('Mac app row', () => {
  it('summarises off, on and the two trouble states', () => {
    expect(macSummary(false, 'off')).toBe('off')
    expect(macSummary(true, 'idle')).toBe('on')
    expect(macSummary(true, 'syncing')).toBe('on')
    expect(macSummary(true, 'offline')).toBe('on · offline')
    expect(macSummary(true, 'paused')).toBe('on · paused')
  })
  it('says when it last synced', () => {
    const t = new Date(2026, 11, 14, 15, 5).getTime()
    expect(syncedAgo(t, t + 10_000)).toBe('just now')
    expect(syncedAgo(t, t + 60_000)).toBe('1 minute ago')
    expect(syncedAgo(t, t + 5 * 60_000)).toBe('5 minutes ago')
    expect(syncedAgo(t, t + 2 * 3600_000)).toBe('3:05pm')
    expect(macStateLine(t, t + 5 * 60_000)).toBe('On. Last synced 5 minutes ago.')
    expect(macStateLine(null, t)).toBe('On. Checking now.')
  })
})
