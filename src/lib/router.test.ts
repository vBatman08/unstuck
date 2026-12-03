import { describe, expect, it } from 'vitest'
import { parseHash, viewForRoute } from './router'

describe('viewForRoute', () => {
  it('maps routes to views', () => {
    expect(viewForRoute('today')).toBe('schedule')
    expect(viewForRoute('plan')).toBe('schedule')
    expect(viewForRoute('tasks')).toBe('tasks')
    expect(viewForRoute('history')).toBe('history')
    expect(viewForRoute('setup')).toBe('setup')
    expect(viewForRoute('settings')).toBe('setup')
    expect(viewForRoute('import')).toBe('setup')
    expect(viewForRoute('privacy')).toBe('privacy')
  })
  it('treats unknown hashes as the schedule', () => {
    expect(viewForRoute(parseHash('#/nope').route)).toBe('schedule')
    expect(viewForRoute(parseHash('').route)).toBe('schedule')
  })
  it('keeps query strings', () => {
    const p = parseHash('#/tasks?open=abc')
    expect(p.route).toBe('tasks')
    expect(p.query.get('open')).toBe('abc')
  })
})
