import { describe, expect, it } from 'vitest'
import { initialState } from '../../engine/initial'
import { BRIDGE_TTL_MS, hasToken, isFresh, parseHandover, parseWant, readAccount, readPlan, replaceQuestion, wasAsked, claimAsked } from './protocol'

const NOW = 1_800_000_000_000
const acct = { token: 'tok', email: 'a@b.co', supporterUntil: null, code: 'UNSTUCK-7K3M9QXD' }

describe('isFresh', () => {
  it('accepts up to ten minutes old and rejects older, future and non-numbers', () => {
    expect(isFresh(NOW, NOW)).toBe(true)
    expect(isFresh(NOW - BRIDGE_TTL_MS, NOW)).toBe(true)
    expect(isFresh(NOW - BRIDGE_TTL_MS - 1, NOW)).toBe(false)
    expect(isFresh(NOW + 30_000, NOW)).toBe(true)
    expect(isFresh(NOW + 120_000, NOW)).toBe(false)
    expect(isFresh('1', NOW)).toBe(false)
    expect(isFresh(Number.NaN, NOW)).toBe(false)
    expect(isFresh(undefined, NOW)).toBe(false)
  })
})

describe('parseWant', () => {
  it('needs a known what and a fresh time', () => {
    expect(parseWant({ what: 'plan', at: NOW }, NOW)).toEqual({ what: 'plan', at: NOW })
    expect(parseWant({ what: 'account', at: NOW - 1000 }, NOW)?.what).toBe('account')
    expect(parseWant({ what: 'other', at: NOW }, NOW)).toBeNull()
    expect(parseWant({ what: 'plan', at: NOW - BRIDGE_TTL_MS - 1 }, NOW)).toBeNull()
    expect(parseWant({ what: 'plan' }, NOW)).toBeNull()
    expect(parseWant(null, NOW)).toBeNull()
    expect(parseWant('plan', NOW)).toBeNull()
    expect(parseWant([], NOW)).toBeNull()
  })
})

describe('parseHandover', () => {
  it('takes text or null as json, and only when fresh', () => {
    expect(parseHandover({ at: NOW, json: '{}' }, NOW)).toEqual({ at: NOW, json: '{}' })
    expect(parseHandover({ at: NOW, json: null }, NOW)).toEqual({ at: NOW, json: null })
    expect(parseHandover({ at: NOW, json: 5 }, NOW)).toBeNull()
    expect(parseHandover({ at: NOW }, NOW)).toBeNull()
    expect(parseHandover({ at: NOW - BRIDGE_TTL_MS - 1, json: null }, NOW)).toBeNull()
    expect(parseHandover('x', NOW)).toBeNull()
  })
})

describe('hasToken', () => {
  it('needs JSON with a non-empty string token', () => {
    expect(hasToken(JSON.stringify(acct))).toBe(true)
    expect(hasToken(JSON.stringify({ token: '' }))).toBe(false)
    expect(hasToken(JSON.stringify({ token: 5 }))).toBe(false)
    expect(hasToken(JSON.stringify({ email: 'x' }))).toBe(false)
    expect(hasToken('nope')).toBe(false)
    expect(hasToken('null')).toBe(false)
    expect(hasToken(null)).toBe(false)
  })
})

describe('wasAsked', () => {
  it('matches only the same kind of ask, made in the last ten minutes', () => {
    const asked = JSON.stringify({ what: 'account', at: NOW - 1000 })
    expect(wasAsked(asked, 'account', NOW)).toBe(true)
    expect(wasAsked(asked, 'plan', NOW)).toBe(false)
    expect(wasAsked(JSON.stringify({ what: 'account', at: NOW - BRIDGE_TTL_MS - 1 }), 'account', NOW)).toBe(false)
    expect(wasAsked(null, 'account', NOW)).toBe(false)
    expect(wasAsked('garbage', 'account', NOW)).toBe(false)
  })
})

describe('claimAsked', () => {
  it('lets only the first of two pages take the marker', () => {
    let marker: string | null = JSON.stringify({ what: 'plan', at: NOW - 1000 })
    const read = () => marker
    const clear = () => void (marker = null)
    expect(claimAsked(read, clear, 'plan', NOW)).toBe(true)
    expect(marker).toBeNull()
    expect(claimAsked(read, clear, 'plan', NOW)).toBe(false)
  })
  it('clears a marker of the wrong kind or too old and refuses it', () => {
    let marker: string | null = JSON.stringify({ what: 'account', at: NOW - 1000 })
    expect(claimAsked(() => marker, () => void (marker = null), 'plan', NOW)).toBe(false)
  })
})

describe('readPlan', () => {
  it('reads a saved plan, and treats missing or damaged text as none', () => {
    const state = initialState()
    const r = readPlan({ at: NOW, json: JSON.stringify(state) })
    expect(r.kind).toBe('plan')
    if (r.kind === 'plan') expect(r.state.tasks).toEqual([])
    expect(readPlan({ at: NOW, json: null }).kind).toBe('none')
    expect(readPlan({ at: NOW, json: 'not json' }).kind).toBe('none')
    expect(readPlan({ at: NOW, json: '{"schemaVersion":2}' }).kind).toBe('none')
  })
})

describe('readAccount', () => {
  it('uses the saved-session parser', () => {
    expect(readAccount({ at: NOW, json: JSON.stringify(acct) })).toEqual(acct)
    expect(readAccount({ at: NOW, json: JSON.stringify({ ...acct, token: '' }) })).toBeNull()
    expect(readAccount({ at: NOW, json: null })).toBeNull()
  })
})

describe('replaceQuestion', () => {
  it('names both task counts', () => {
    expect(replaceQuestion(12, 3)).toBe(
      'Replace the plan in this extension with the one from the website? The website plan has 12 tasks. The plan here has 3 tasks.',
    )
    expect(replaceQuestion(1, 0)).toContain('has 1 task.')
  })
})
