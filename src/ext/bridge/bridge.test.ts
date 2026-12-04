/// <reference types="node" />
// Runs extension/public/bridge.js (read as text) in a bare vm context with fake chrome, localStorage,
// document and timers, and checks each hand-over path.
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { BRIDGE_TTL_MS } from './protocol'

const SOURCE = readFileSync(new URL('../../../extension/public/bridge.js', import.meta.url), 'utf8')
const NOW = 1_800_000_000_000
const acct = JSON.stringify({ token: 'tok', email: 'a@b.co', supporterUntil: null, code: 'C' })

interface Timer {
  at: number
  fn: () => void
}

function setup(opts: { want?: unknown; page?: Record<string, string>; withChrome?: boolean; setFails?: boolean } = {}) {
  const data: Record<string, unknown> = {}
  if (opts.want !== undefined) data['bridge:want'] = opts.want
  const pageReads: string[] = []
  const pageWrites: string[] = []
  let clock = NOW
  const timers: Timer[] = []
  const appended: FakeEl[] = []
  class FakeEl {
    attrs: Record<string, string> = {}
    textContent = ''
    style = { cssText: '' }
    parentNode: { removeChild(e: FakeEl): void } | null = null
    setAttribute(k: string, v: string) {
      this.attrs[k] = v
    }
  }
  const chrome = {
    runtime: { lastError: undefined as unknown },
    storage: {
      local: {
        get(key: string, cb: (r: Record<string, unknown>) => void) {
          cb(key in data ? { [key]: data[key] } : {})
        },
        set(items: Record<string, unknown>, cb: () => void) {
          if (opts.setFails) chrome.runtime.lastError = { message: 'quota' }
          else Object.assign(data, items)
          cb()
          chrome.runtime.lastError = undefined
        },
        remove(key: string, cb: () => void) {
          delete data[key]
          cb()
        },
      },
    },
  }
  const page = opts.page ?? {}
  const localStorage = {
    getItem(k: string) {
      pageReads.push(k)
      return k in page ? page[k] : null
    },
    setItem(k: string) {
      pageWrites.push(k)
    },
    removeItem(k: string) {
      pageWrites.push(k)
    },
  }
  const document = {
    body: {
      appendChild(e: FakeEl) {
        e.parentNode = { removeChild: (x) => void appended.splice(appended.indexOf(x), 1) }
        appended.push(e)
      },
    },
    createElement: () => new FakeEl(),
  }
  const setTimeout = (fn: () => void, ms: number) => void timers.push({ at: clock + ms, fn })
  const run = () =>
    runInNewContext(SOURCE, { ...(opts.withChrome === false ? {} : { chrome }), localStorage, document, setTimeout, Date: { now: () => clock } })
  const advance = (ms: number) => {
    clock += ms
    for (const t of timers.splice(0).sort((a, b) => a.at - b.at)) {
      if (t.at <= clock) t.fn()
      else timers.push(t)
    }
  }
  return { data, pageReads, pageWrites, appended, run, advance, timers }
}

describe('bridge.js', () => {
  it('does nothing when chrome.storage is missing', () => {
    const s = setup({ withChrome: false })
    expect(() => s.run()).not.toThrow()
    expect(s.pageReads).toEqual([])
  })

  it('does nothing without a want, with a malformed one, or with an old one', () => {
    for (const want of [undefined, 'plan', { what: 'plan' }, { what: 'x', at: NOW }, { what: 'plan', at: NOW - BRIDGE_TTL_MS - 1 }]) {
      const s = setup({ want, page: { 'unstuck:v1': '{}', 'unstuck:account': acct } })
      s.run()
      expect(s.pageReads).toEqual([])
      expect(s.data['bridge:plan']).toBeUndefined()
      expect(s.data['bridge:account']).toBeUndefined()
      expect(s.appended).toEqual([])
    }
  })

  it('hands over the plan, removes the want and shows the line once', () => {
    const s = setup({ want: { what: 'plan', at: NOW - 1000 }, page: { 'unstuck:v1': '{"a":1}', 'unstuck:account': acct } })
    s.run()
    expect(s.data['bridge:plan']).toEqual({ at: NOW, json: '{"a":1}' })
    expect(s.data['bridge:want']).toBeUndefined()
    expect(s.pageReads).toEqual(['unstuck:v1'])
    expect(s.pageWrites).toEqual([])
    expect(s.appended).toHaveLength(1)
    expect(s.appended[0].textContent).toBe('Sent to the Unstuck extension. You can close this tab.')
    expect(s.appended[0].attrs.role).toBe('status')
    s.advance(7999)
    expect(s.appended).toHaveLength(1)
    s.advance(1)
    expect(s.appended).toHaveLength(0)
  })

  it('hands over null when the page has no plan', () => {
    const s = setup({ want: { what: 'plan', at: NOW } })
    s.run()
    expect(s.data['bridge:plan']).toEqual({ at: NOW, json: null })
  })

  it('hands over a waiting session straight away and never reads the plan', () => {
    const s = setup({ want: { what: 'account', at: NOW }, page: { 'unstuck:account': acct, 'unstuck:v1': '{}' } })
    s.run()
    expect(s.data['bridge:account']).toEqual({ at: NOW, json: acct })
    expect(s.data['bridge:want']).toBeUndefined()
    expect(s.pageReads).toEqual(['unstuck:account'])
    expect(s.appended).toHaveLength(1)
  })

  it('polls once a second until a session appears', () => {
    const page: Record<string, string> = {}
    const s = setup({ want: { what: 'account', at: NOW }, page })
    s.run()
    expect(s.data['bridge:account']).toBeUndefined()
    s.advance(1000)
    s.advance(1000)
    expect(s.data['bridge:account']).toBeUndefined()
    page['unstuck:account'] = acct
    s.advance(1000)
    expect(s.data['bridge:account']).toEqual({ at: NOW + 3000, json: acct })
    expect(s.data['bridge:want']).toBeUndefined()
    s.advance(10_000)
    expect(s.timers).toEqual([])
  })

  it('does not hand over a session that is not JSON or has no token', () => {
    for (const bad of ['nope', '{"token":""}', '{"email":"x"}', 'null']) {
      const s = setup({ want: { what: 'account', at: NOW }, page: { 'unstuck:account': bad } })
      s.run()
      s.advance(1000)
      expect(s.data['bridge:account']).toBeUndefined()
    }
  })

  it('stops polling when the want disappears', () => {
    const s = setup({ want: { what: 'account', at: NOW } })
    s.run()
    delete s.data['bridge:want']
    s.advance(1000)
    expect(s.timers).toEqual([])
    expect(s.data['bridge:account']).toBeUndefined()
  })

  it('stops polling after ten minutes', () => {
    const s = setup({ want: { what: 'account', at: NOW + 60_000 } })
    s.run()
    for (let i = 0; i < 700; i++) s.advance(1000)
    expect(s.timers).toEqual([])
    expect(s.data['bridge:account']).toBeUndefined()
  })

  it('keeps the want and shows nothing when the extension cannot save', () => {
    const s = setup({ want: { what: 'plan', at: NOW }, setFails: true })
    s.run()
    expect(s.data['bridge:plan']).toBeUndefined()
    expect(s.data['bridge:want']).toBeDefined()
    expect(s.appended).toEqual([])
  })
})
