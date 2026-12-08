/// <reference types="node" />
// Runs extension/public/background.js (read as text) in a bare vm context with a fake chrome.
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { buildQueue, headsUp, stabilizeAt, toStored } from '../features/reminders/queue'

const SOURCE = readFileSync(new URL('../../extension/public/background.js', import.meta.url), 'utf8')
const NOW = 1_800_000_000_000
const MIN = 60_000

type Fn = (...a: unknown[]) => unknown
interface Item {
  tag: string
  atMs: number
  title: string
  body: string
  url?: string
}

function setup(opts: { queue?: unknown; permitted?: boolean; withNotifications?: boolean; clock?: number; delay?: number } = {}) {
  let clock = opts.clock ?? NOW
  let permitted = opts.permitted ?? true
  // Optional storage latency, so overlapping read-modify-write sequences interleave like the real thing.
  const later = (f: () => void) => (opts.delay ? void setTimeout(f, opts.delay) : f())
  const data: Record<string, unknown> = {}
  if (opts.queue !== undefined) data['reminders:queue'] = opts.queue
  const alarms = new Map<string, number>()
  const created: { id: string; o: Record<string, unknown> }[] = []
  const cleared: string[] = []
  const tabs: string[] = []
  const l: Record<string, Fn[]> = {}
  const ev = (name: string) => ({ addListener: (f: Fn) => void (l[name] ??= []).push(f) })
  const chrome: Record<string, unknown> = {
    runtime: { lastError: undefined, getURL: (p: string) => 'chrome-extension://abc/' + p, onInstalled: ev('installed'), onStartup: ev('startup') },
    storage: {
      local: {
        get: (k: string | string[], cb: (r: Record<string, unknown>) => void) => {
          const out: Record<string, unknown> = {}
          for (const key of Array.isArray(k) ? k : [k]) if (key in data) out[key] = JSON.parse(JSON.stringify(data[key]))
          later(() => cb(out))
        },
        set: (o: Record<string, unknown>, cb: () => void) => {
          later(() => {
            Object.assign(data, JSON.parse(JSON.stringify(o)))
            cb()
          })
        },
      },
      onChanged: ev('changed'),
    },
    alarms: {
      getAll: (cb: (a: { name: string }[]) => void) => cb([...alarms.keys()].map((name) => ({ name }))),
      clear: (n: string) => void alarms.delete(n),
      create: (n: string, i: { when: number }) => void alarms.set(n, i.when),
      onAlarm: ev('alarm'),
    },
    permissions: { contains: (_p: unknown, cb: (ok: boolean) => void) => cb(permitted), onAdded: ev('added') },
    tabs: { create: (p: { url: string }) => void tabs.push(p.url) },
  }
  if (opts.withNotifications !== false) {
    chrome.notifications = {
      create: (id: string, o: Record<string, unknown>) => void created.push({ id, o }),
      clear: (id: string) => void cleared.push(id),
      onClicked: ev('clicked'),
    }
  }
  runInNewContext(SOURCE, { chrome, Date: { now: () => clock } })
  const idle = async (ms = 0) => {
    for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, ms))
  }
  const fire = async (name: string, ...args: unknown[]) => {
    ;(l[name] ?? []).forEach((f) => f(...args))
    await idle(opts.delay ? opts.delay + 1 : 0)
  }
  return {
    data, alarms, created, cleared, tabs, l, fire,
    setQueue: (q: unknown) => {
      data['reminders:queue'] = q
      return fire('changed', { 'reminders:queue': {} }, 'local')
    },
    setClock: (t: number) => void (clock = t),
    setPermitted: (p: boolean) => void (permitted = p),
    idle,
  }
}

const item = (tag: string, atMs: number, extra: Partial<Item> = {}): Item => ({ tag, atMs, title: 'Work block', body: 'Starts in 5 minutes.', ...extra })
const queue = (...items: Item[]) => ({ v: 1, items })

describe('background.js', () => {
  it('registers every listener at the top level', async () => {
    const s = setup()
    for (const n of ['installed', 'startup', 'changed', 'alarm', 'clicked', 'added']) expect(s.l[n]?.length).toBe(1)
  })

  it('sets one alarm per future item on install and start-up', async () => {
    const s = setup({ queue: queue(item('a', NOW + MIN), item('b', NOW + 2 * MIN), item('old', NOW - 11 * MIN)) })
    await s.fire('installed')
    expect([...s.alarms]).toEqual([['r:a', NOW + MIN], ['r:b', NOW + 2 * MIN]])
    s.alarms.clear()
    await s.fire('startup')
    expect(s.alarms.size).toBe(2)
  })

  it('replaces the alarms when the queue changes, leaving other alarms alone', async () => {
    const s = setup({ queue: queue(item('a', NOW + MIN)) })
    await s.fire('installed')
    s.alarms.set('other', 1)
    await s.setQueue(queue(item('b', NOW + 3 * MIN)))
    expect([...s.alarms].sort()).toEqual([['other', 1], ['r:b', NOW + 3 * MIN]])
  })

  it('ignores storage changes to other keys and other areas', async () => {
    const s = setup({ queue: queue(item('a', NOW + MIN)) })
    await s.fire('changed', { other: {} }, 'local')
    await s.fire('changed', { 'reminders:queue': {} }, 'sync')
    expect(s.alarms.size).toBe(0)
  })

  it('shows a notification on time when permitted', async () => {
    const s = setup({ queue: queue(item('a', NOW + MIN, { title: 'Hi', body: 'There' })) })
    s.setClock(NOW + MIN)
    await s.fire('alarm', { name: 'r:a' })
    expect(s.created).toEqual([{ id: 'a', o: { type: 'basic', iconUrl: 'icon-128.png', title: 'Hi', message: 'There' } }])
  })

  it('shows nothing without the permission, or when chrome.notifications is missing', async () => {
    const q = queue(item('a', NOW + MIN))
    const s = setup({ queue: q, permitted: false })
    s.setClock(NOW + MIN)
    await s.fire('alarm', { name: 'r:a' })
    expect(s.created).toEqual([])
    const t = setup({ queue: q, withNotifications: false })
    t.setClock(NOW + MIN)
    await expect(t.fire('alarm', { name: 'r:a' })).resolves.toBeUndefined()
  })

  it('drops an alarm more than 11 minutes late and one no longer in the queue', async () => {
    const s = setup({ queue: queue(item('a', NOW + MIN)) })
    s.setClock(NOW + MIN + 11 * MIN + 1)
    await s.fire('alarm', { name: 'r:a' })
    await s.fire('alarm', { name: 'r:gone' })
    expect(s.created).toEqual([])
    s.setClock(NOW + MIN + 11 * MIN)
    await s.fire('alarm', { name: 'r:a' })
    expect(s.created).toHaveLength(1)
  })

  it('every alarm also re-sets the alarms', async () => {
    const s = setup({ queue: queue(item('a', NOW + MIN), item('b', NOW + 2 * MIN)) })
    s.setClock(NOW + MIN)
    await s.fire('alarm', { name: 'r:a' })
    expect([...s.alarms.keys()]).toEqual(['r:b'])
  })

  it('a click opens the new tab page with the url remembered when it was shown, even after the queue moved on', async () => {
    const s = setup({ queue: queue(item('a', NOW + MIN, { url: '#/today?recap=1' }), item('b', NOW + MIN)) })
    s.setClock(NOW + MIN)
    await s.fire('alarm', { name: 'r:a' })
    await s.fire('alarm', { name: 'r:b' })
    await s.setQueue(queue(item('c', NOW + 30 * MIN)))
    await s.fire('clicked', 'a')
    await s.fire('clicked', 'b')
    await s.fire('clicked', 'unknown')
    expect(s.tabs).toEqual([
      'chrome-extension://abc/newtab.html#/today?recap=1',
      'chrome-extension://abc/newtab.html',
      'chrome-extension://abc/newtab.html',
    ])
    expect(s.cleared).toEqual(['a', 'b', 'unknown'])
  })

  it('shows one notification per tag: a rebuilt queue with the same tag later does not show again', async () => {
    // 15:55 "Starts in 5 minutes." then (via headsUp at 15:56) the same tag at 16:00 "Starts now."
    const t0 = new Date(2026, 11, 8, 15, 55).getTime()
    const mk = (nowIso: string) =>
      toStored(buildQueue(headsUp([{ at: '2026-12-08T16:00', kind: 'blockStart', title: 'W', body: 'Maths. Starts now.', tag: 'block:x' }], nowIso), [], nowIso))
    const s = setup({ queue: mk('2026-12-08T15:50'), clock: t0 - 5 * MIN })
    await s.fire('installed')
    s.setClock(t0)
    await s.fire('alarm', { name: 'r:block:x' })
    expect(s.created.map((c) => c.o.message)).toEqual(['Maths. Starts in 5 minutes.'])
    s.setClock(t0 + MIN)
    await s.setQueue(mk('2026-12-08T15:56'))
    expect(s.alarms.has('r:block:x')).toBe(false)
    s.setClock(t0 + 5 * MIN)
    await s.fire('alarm', { name: 'r:block:x' })
    expect(s.created).toHaveLength(1)
  })

  it('a due alarm survives a queue rewrite during a gap and shows once; 12 minutes late shows nothing', async () => {
    const s = setup({ queue: queue(item('recap', NOW + MIN), item('stale', NOW + MIN)), clock: NOW })
    await s.fire('installed')
    s.setClock(NOW + 9 * MIN) // laptop slept, both are 8 minutes late, alarms not yet fired
    await s.setQueue(queue(item('recap', NOW + MIN))) // page rewrote the queue
    expect(s.alarms.get('r:recap')).toBe(NOW + 9 * MIN + 1000)
    s.setClock(NOW + 9 * MIN + 1000)
    await s.fire('alarm', { name: 'r:recap' })
    await s.setQueue(queue(item('recap', NOW + MIN)))
    await s.fire('alarm', { name: 'r:recap' })
    expect(s.created).toHaveLength(1)
    const t = setup({ queue: queue(item('old', NOW)), clock: NOW + 12 * MIN })
    await t.fire('installed')
    expect(t.alarms.size).toBe(0)
    await t.fire('alarm', { name: 'r:old' })
    expect(t.created).toEqual([])
  })

  it('does not show an item that moved later under the same tag (alarm more than a minute early)', async () => {
    const s = setup({ queue: queue(item('a', NOW + 30 * MIN)), clock: NOW + 5 * MIN })
    await s.fire('alarm', { name: 'r:a' })
    expect(s.created).toEqual([])
    expect(s.data['reminders:fired']).toBeUndefined()
  })

  it('an undated tag shows again 12+ hours later; a falling-behind item shows once across minute ticks', async () => {
    const s = setup({ queue: queue(item('block:w', NOW + MIN)), clock: NOW + MIN })
    await s.fire('alarm', { name: 'r:block:w' })
    const next = NOW + MIN + 7 * 24 * 60 * MIN
    s.setClock(next)
    await s.setQueue(queue(item('block:w', next)))
    await s.fire('alarm', { name: 'r:block:w' })
    expect(s.created).toHaveLength(2)
    // critical item, at: now every minute, stabilised
    const seen = new Map<string, string>()
    const crit = (at: string) => ({ at, kind: 'fallingBehind' as const, title: 'Plan', body: 'b', tag: 'critical:m:2026-12-08' })
    const minute = (now: string) => toStored(buildQueue(stabilizeAt([crit(now)], seen), [], now))
    const q1 = minute('2026-12-08T20:00')
    const q2 = minute('2026-12-08T20:01')
    expect(JSON.stringify(q2)).toBe(JSON.stringify(q1))
    const t0 = q1.items[0].atMs
    const u = setup({ queue: q1, clock: t0 })
    await u.fire('installed')
    expect(u.alarms.get('r:critical:m:2026-12-08')).toBe(t0 + 1000)
    u.setClock(t0 + 1000)
    await u.fire('alarm', { name: 'r:critical:m:2026-12-08' })
    u.setClock(t0 + MIN)
    await u.setQueue(q2)
    await u.fire('alarm', { name: 'r:critical:m:2026-12-08' })
    expect(u.created).toHaveLength(1)
  })

  it('prunes fired entries older than 48 hours', async () => {
    const s = setup({ queue: queue(), clock: NOW })
    s.data['reminders:fired'] = { old: { atMs: NOW - 49 * 60 * MIN, url: '' }, fresh: { atMs: NOW - MIN, url: '' } }
    await s.fire('installed')
    expect(Object.keys(s.data['reminders:fired'] as object)).toEqual(['fresh'])
  })

  it('two alarms at the same moment with slow storage each show once, and both tags are remembered', async () => {
    const s = setup({ queue: queue(item('a', NOW + MIN), item('b', NOW + MIN)), delay: 2 })
    s.setClock(NOW + MIN)
    await s.fire('alarm', { name: 'r:a' }, undefined)
    await s.fire('alarm', { name: 'r:b' })
    await s.fire('alarm', { name: 'r:a' })
    expect(s.created.map((c) => c.id).sort()).toEqual(['a', 'b'])
    expect(Object.keys(s.data['reminders:fired'] as object).sort()).toEqual(['a', 'b'])
    // truly simultaneous: both fire before either finishes
    const u = setup({ queue: queue(item('a', NOW + MIN), item('b', NOW + MIN)), delay: 2 })
    u.setClock(NOW + MIN)
    u.l['alarm'].forEach((f) => {
      f({ name: 'r:a' })
      f({ name: 'r:b' })
    })
    await u.idle(5)
    await u.fire('installed')
    expect(u.created.map((c) => c.id).sort()).toEqual(['a', 'b'])
    expect(Object.keys(u.data['reminders:fired'] as object).sort()).toEqual(['a', 'b'])
    expect(u.alarms.size).toBe(0)
  })

  it('a prune never overwrites an alarm that was recorded meanwhile', async () => {
    const u = setup({ queue: queue(item('a', NOW + MIN)), delay: 2 })
    u.data['reminders:fired'] = { old: { atMs: NOW - 49 * 60 * MIN, url: '' } }
    u.setClock(NOW + MIN)
    u.fire('installed')
    u.fire('alarm', { name: 'r:a' })
    await u.idle(5)
    expect(Object.keys(u.data['reminders:fired'] as object)).toEqual(['a'])
    expect(u.created).toHaveLength(1)
    await u.fire('installed')
    expect(u.alarms.size).toBe(0)
  })

  it('without the permission an alarm does not loop; once granted, a new sync shows a still-in-window item once', async () => {
    const s = setup({ queue: queue(item('a', NOW + MIN)), permitted: false })
    await s.fire('installed')
    s.setClock(NOW + MIN)
    let lateAlarms = 0
    for (let i = 0; i < 5; i++) {
      await s.fire('alarm', { name: 'r:a' })
      if (s.alarms.has('r:a')) lateAlarms++
    }
    expect(lateAlarms).toBeLessThanOrEqual(1)
    expect(s.alarms.has('r:a')).toBe(false)
    expect(s.created).toEqual([])
    // a future item still gets its normal alarm
    await s.setQueue(queue(item('a', NOW + MIN), item('f', NOW + 30 * MIN)))
    expect([...s.alarms.keys()]).toEqual(['r:f'])
    s.setPermitted(true)
    s.setClock(NOW + 2 * MIN)
    await s.setQueue(queue(item('a', NOW + MIN)))
    expect(s.alarms.get('r:a')).toBe(NOW + 2 * MIN + 1000)
    s.setClock(NOW + 2 * MIN + 1000)
    await s.fire('alarm', { name: 'r:a' })
    await s.fire('alarm', { name: 'r:a' })
    expect(s.created).toHaveLength(1)
  })

  it('a late alarm delayed by Chrome to about 30 s still shows when 9m45s late; over 11 minutes does not', async () => {
    const s = setup({ queue: queue(item('a', NOW)), clock: NOW + 9 * MIN + 45_000 })
    await s.fire('installed')
    expect(s.alarms.get('r:a')).toBe(NOW + 9 * MIN + 46_000)
    s.setClock(NOW + 9 * MIN + 45_000 + 30_000)
    await s.fire('alarm', { name: 'r:a' })
    expect(s.created).toHaveLength(1)
    const t = setup({ queue: queue(item('a', NOW)), clock: NOW + 11 * MIN + 1 })
    await t.fire('alarm', { name: 'r:a' })
    expect(t.created).toEqual([])
  })

  it('a broken queue does nothing and does not throw', async () => {
    for (const q of [undefined, null, 'x', 5, {}, { v: 2, items: [] }, { v: 1, items: 'no' }, { v: 1, items: [null, 3, { tag: 'a' }, { tag: 'b', atMs: 'x', title: '', body: '' }] }]) {
      const s = setup({ queue: q })
      await expect(
        (async () => {
          await s.fire('installed')
          await s.fire('alarm', { name: 'r:a' })
          await s.fire('alarm', undefined)
          await s.fire('clicked', 'a')
        })(),
      ).resolves.toBeUndefined()
      expect(s.alarms.size).toBe(0)
      expect(s.created).toEqual([])
    }
  })

  it('does not throw when chrome is missing pieces', async () => {
    expect(() => runInNewContext(SOURCE, { chrome: {}, Date: { now: () => NOW } })).not.toThrow()
    expect(() => runInNewContext(SOURCE, { Date: { now: () => NOW } })).not.toThrow()
  })
})
