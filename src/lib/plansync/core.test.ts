import { describe, expect, it } from 'vitest'
import { reducers as R } from '../../engine/actions'
import { initialState } from '../../engine/initial'
import type { AppState, Chunk, Task } from '../../types'
import { createPlanSync, SYNC_KEY } from './core'
import type { PlanSync, SyncAccount, SyncDeps } from './core'
import { syncPayload } from './merge'

const chunk = (id: string, estMin = 60): Chunk => ({ id, title: id, estMin, loggedMin: 0, done: false })
const task = (id: string): Task => ({
  id, title: id, kind: 'project', due: '2026-12-20T09:00', originalDue: '2026-12-20T09:00',
  chunks: [chunk(`${id}-c`)], source: { type: 'manual' }, createdOn: '2026-12-01',
})
const D = '2026-12-14'
const R0 = 1_700_000_000_000 // the server's first save gets the time in ms
const OWNER: SyncAccount = { token: 'tok', email: 'owner@example.com', owner: true }

class FakeServer {
  rev = 0
  state: unknown = null
  puts = 0
  lastPuts = new Map<string, string>()
  last: { client: string; put: string }[] = []
  gets = 0
  deletes = 0
  down = false
  loseReply = false
  putDown = false
  status: number | null = null
  /** Runs once, right before the next PUT is answered (lets a test change things mid-flight). */
  beforePut: (() => void) | null = null
  handler = async (url: string, init?: RequestInit): Promise<Response> => {
    if (this.down) throw new TypeError('network')
    const method = init?.method ?? 'GET'
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
    if (this.status !== null) return json({ error: 'x' }, this.status)
    if (url.startsWith('/api/plan') && method === 'GET') {
      this.gets++
      const since = Number(new URL(url, 'http://x').searchParams.get('since') ?? 0)
      const lastPut = this.lastPuts.get(new URL(url, 'http://x').searchParams.get('client') ?? '') ?? null
      if (this.rev === since) return json({ rev: this.rev, lastPut })
      return json({ rev: this.rev, state: this.state, lastPut })
    }
    if (url === '/api/plan' && method === 'PUT') {
      if (this.putDown) throw new TypeError('network')
      this.puts++
      const hook = this.beforePut
      this.beforePut = null
      hook?.()
      const body = JSON.parse(String(init?.body)) as { base: number; state: unknown }
      const { client, put } = body as unknown as { client?: string; put?: string }
      if (!client || !put) return json({ error: 'ids' }, 400)
      this.last.push({ client, put })
      if (body.base !== this.rev) return json({ rev: this.rev, state: this.state, lastPut: this.lastPuts.get(client) ?? null }, 409)
      this.rev = this.rev === 0 ? R0 : this.rev + 1
      this.state = body.state
      this.lastPuts.set(client, put)
      /** A reply that never arrives. */
      if (this.loseReply) {
        this.loseReply = false
        throw new TypeError('lost reply')
      }
      return json({ rev: this.rev })
    }
    if (url === '/api/plan' && method === 'DELETE') {
      this.deletes++
      this.rev = 0
      this.state = null
      return new Response(null, { status: 204 })
    }
    if (url === '/api/link' && method === 'POST') return json({ code: 'ABCDE23456', expiresInSec: 600 })
    return json({ error: 'no' }, 404)
  }
}

function setup(initial: AppState = initialState(), opts: { limit?: { max: number }; account?: SyncAccount | null; locks?: SyncDeps['locks']; visible?: boolean } = {}) {
  const server = new FakeServer()
  const store = new Map<string, string>()
  let live = initial
  let clock = 1000
  let visible = opts.visible ?? true
  let account: SyncAccount | null = opts.account === undefined ? OWNER : opts.account
  const applied: AppState[] = []
  const sync: PlanSync = createPlanSync({
    enabled: true,
    apiBase: '/api',
    fetch: ((url: string, init?: RequestInit) => server.handler(url, init)) as unknown as typeof fetch,
    storage: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => {
        if (opts.limit && v.length > opts.limit.max) throw new Error('QuotaExceededError')
        store.set(k, v)
      },
      removeItem: (k) => void store.delete(k),
    },
    now: () => clock++,
    account: () => account,
    getState: () => live,
    setState: (s) => {
      live = s
      applied.push(s)
    },
    visible: () => visible,
    locks: opts.locks,
  })
  return {
    server, store, sync, applied, limit: opts.limit,
    get live() { return live },
    set live(s: AppState) { live = s },
    setAccount: (a: SyncAccount | null) => { account = a },
    setVisible: (v: boolean) => { visible = v },
    rec: () => (store.has(SYNC_KEY) ? (JSON.parse(store.get(SYNC_KEY)!) as { rev: number; sub: string; base: AppState; on: boolean; client: string; pending?: { put: string; state: AppState } }) : null),
  }
}

async function turnedOn(initial: AppState) {
  const t = setup(initial)
  expect(await t.sync.begin()).toEqual({ kind: 'on' })
  return t
}

describe('turning on', () => {
  it('uploads the plan to an empty server and saves rev and base', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    expect(t.server.rev).toBe(R0)
    expect((t.server.state as AppState).tasks.map((x) => x.id)).toEqual(['a'])
    expect(t.rec()).toMatchObject({ v: 1, on: true, sub: 'owner@example.com', rev: R0 })
    expect(t.sync.getStatus().on).toBe(true)
  })

  it('never uploads theme, supporter or feed links', async () => {
    let s = R.addFeed(initialState(), { id: 'f', kind: 'canvas', label: 'Canvas', url: 'https://example.invalid/secret' })
    s = R.updateSettings(s, { theme: 'dark', supporter: true })
    const t = await turnedOn(s)
    const text = JSON.stringify(t.server.state)
    expect(text).not.toContain('secret')
    expect(text).not.toContain('dark')
    expect(t.live.feeds[0].url).toBe('https://example.invalid/secret')
  })

  it('asks which plan to keep when the server already has a different one', async () => {
    const t = setup(R.addTasks(initialState(), [task('mine')]))
    t.server.rev = 4
    t.server.state = syncPayload(R.addTasks(initialState(), [task('theirs')]))
    const r = await t.sync.begin()
    expect(r.kind).toBe('conflict')
    expect(t.server.puts).toBe(0)
    expect(t.rec()).toBeNull()
    if (r.kind !== 'conflict') return
    const used = await t.sync.resolve('server', r.rev, r.remote)
    expect(used).toEqual({ kind: 'on' })
    expect(t.live.tasks.map((x) => x.id)).toEqual(['theirs'])
    expect(t.rec()?.rev).toBe(4)
  })

  it('"replace it with this browser\'s plan" overwrites the server copy', async () => {
    const t = setup(R.addTasks(initialState(), [task('mine')]))
    t.server.rev = 4
    t.server.state = syncPayload(R.addTasks(initialState(), [task('theirs')]))
    const r = await t.sync.begin()
    if (r.kind !== 'conflict') throw new Error('expected a conflict')
    expect(await t.sync.resolve('mine', r.rev, r.remote)).toEqual({ kind: 'on' })
    expect((t.server.state as AppState).tasks.map((x) => x.id)).toEqual(['mine'])
    expect(t.rec()?.rev).toBe(5)
  })

  it('does not apply or overwrite a server copy that does not parse', async () => {
    const t = setup(R.addTasks(initialState(), [task('mine')]))
    t.server.rev = R0 + 1
    t.server.state = { schemaVersion: 1, tasks: 'nope', courses: [], workLog: [] }
    const r = await t.sync.begin()
    expect(r.kind).toBe('error')
    expect(t.server.puts).toBe(0)
    expect(t.rec()).toBeNull()
  })

  it('refuses for an account that is not the owner', async () => {
    const t = setup(initialState(), { account: { ...OWNER, owner: false } })
    expect((await t.sync.begin()).kind).toBe('error')
    expect(t.server.gets).toBe(0)
  })
})

describe('rounds', () => {
  it('uploads a local change and then has nothing more to send', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.live = R.logChunkTime(t.live, { chunkId: 'a-c', minutes: 20, date: D })
    await t.sync.sync()
    expect(t.server.rev).toBe(R0 + 1)
    const puts = t.server.puts
    await t.sync.sync()
    await t.sync.sync()
    expect(t.server.puts).toBe(puts)
    expect(t.rec()?.rev).toBe(R0 + 1)
  })

  it('applies news from the server without uploading it back', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.server.rev = R0 + 1
    t.server.state = syncPayload(R.addTasks(t.live, [task('b')]))
    const puts = t.server.puts
    await t.sync.sync()
    expect(t.live.tasks.map((x) => x.id)).toEqual(['a', 'b'])
    expect(t.server.puts).toBe(puts)
    expect(t.rec()?.rev).toBe(R0 + 1)
    await t.sync.sync()
    expect(t.server.puts).toBe(puts)
    expect(t.applied).toHaveLength(1)
  })

  it('keeps this device\'s theme and feed link when news arrives', async () => {
    let s = R.addFeed(R.addTasks(initialState(), [task('a')]), { id: 'f', kind: 'canvas', label: 'Canvas', url: 'https://example.invalid/x' })
    s = R.updateSettings(s, { theme: 'dark' })
    const t = await turnedOn(s)
    t.server.rev = R0 + 1
    t.server.state = syncPayload(R.addTasks(t.live, [task('b')]))
    await t.sync.sync()
    expect(t.live.settings.theme).toBe('dark')
    expect(t.live.feeds[0].url).toBe('https://example.invalid/x')
  })

  it('merges and retries when the server moved on between the ask and the upload', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.live = R.logChunkTime(t.live, { chunkId: 'a-c', minutes: 20, date: D })
    // After our GET (nothing new) the Mac logs 10 more and uploads.
    t.server.beforePut = () => {
      const theirs = R.logChunkTime(R.addTasks(initialState(), [task('a')]), { chunkId: 'a-c', minutes: 10, date: D })
      t.server.rev = R0 + 1
      t.server.state = syncPayload(theirs)
    }
    await t.sync.sync()
    const final = t.server.state as AppState
    expect(final.workLog.reduce((n, w) => n + w.minutes, 0)).toBe(30)
    expect(t.live.workLog.reduce((n, w) => n + w.minutes, 0)).toBe(30)
    expect(t.live.tasks[0].chunks[0].loggedMin).toBe(30)
    expect(t.rec()?.rev).toBe(R0 + 2)
  })

  it('does not lose or overwrite a change made while the upload is in flight', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.live = R.logChunkTime(t.live, { chunkId: 'a-c', minutes: 20, date: D })
    t.server.beforePut = () => {
      t.live = R.addTasks(t.live, [task('typed-meanwhile')])
    }
    await t.sync.sync()
    expect(t.live.tasks.map((x) => x.id)).toEqual(['a', 'typed-meanwhile'])
    expect((t.server.state as AppState).tasks.map((x) => x.id)).toEqual(['a'])
    await t.sync.sync()
    expect((t.server.state as AppState).tasks.map((x) => x.id)).toEqual(['a', 'typed-meanwhile'])
  })

  it('a change made while news is being fetched is merged into the live plan', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.server.rev = R0 + 1
    t.server.state = syncPayload(R.addTasks(t.live, [task('b')]))
    const orig = t.server.handler
    t.server.handler = async (url, init) => {
      const res = await orig(url, init)
      if ((init?.method ?? 'GET') === 'GET') t.live = R.addTasks(t.live, [task('c')])
      return res
    }
    await t.sync.sync()
    expect(t.live.tasks.map((x) => x.id).sort()).toEqual(['a', 'b', 'c'])
    expect((t.server.state as AppState).tasks.map((x) => x.id).sort()).toEqual(['a', 'b', 'c'])
  })

  it('does not apply a server copy that does not parse, and does not overwrite it', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.live = R.addTasks(t.live, [task('local-only')])
    t.server.rev = R0 + 1
    const broken = { schemaVersion: 1, tasks: [{ id: 5 }], courses: [], workLog: [] }
    t.server.state = broken
    const puts = t.server.puts
    await t.sync.sync()
    expect(t.server.puts).toBe(puts)
    expect(t.server.state).toBe(broken)
    expect(t.live.tasks.map((x) => x.id)).toEqual(['a', 'local-only'])
    expect(t.sync.getStatus().phase).toBe('paused')
  })

  it('network trouble keeps the plan and says so quietly, then recovers', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.live = R.addTasks(t.live, [task('b')])
    t.server.down = true
    await t.sync.sync()
    expect(t.live.tasks).toHaveLength(2)
    expect(t.sync.getStatus()).toMatchObject({ phase: 'offline', on: true })
    expect(t.sync.getStatus().note).toMatch(/safe here/)
    t.server.down = false
    await t.sync.sync()
    expect(t.sync.getStatus().phase).toBe('idle')
    expect((t.server.state as AppState).tasks).toHaveLength(2)
  })

  it('401 and 403 pause with a reason; the plan stays', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.server.status = 401
    await t.sync.sync()
    expect(t.sync.getStatus()).toMatchObject({ phase: 'paused', on: true })
    expect(t.sync.getStatus().note).toMatch(/signed out/)
    const gets = t.server.gets
    t.server.status = null
    await t.sync.sync()
    expect(t.server.gets).toBe(gets) // paused: no more asking until the account changes
    t.setAccount({ ...OWNER, token: 'fresh' })
    t.sync.checkAccount()
    await t.sync.sync()
    expect(t.sync.getStatus().phase).toBe('idle')
    t.server.status = 403
    await t.sync.sync()
    expect(t.sync.getStatus().phase).toBe('paused')
    expect(t.live.tasks).toHaveLength(1)
  })

  it('a server with nothing although rev > 0 turns sync off here and keeps the plan', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.server.rev = 0
    t.server.state = null
    await t.sync.sync()
    expect(t.rec()).toBeNull()
    expect(t.sync.getStatus()).toMatchObject({ on: false, phase: 'off' })
    expect(t.live.tasks).toHaveLength(1)
  })

  it('signing out or a different account turns sync off and keeps the plan', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.setAccount(null)
    t.sync.checkAccount()
    expect(t.rec()).toBeNull()
    expect(t.live.tasks).toHaveLength(1)
    const u = await turnedOn(R.addTasks(initialState(), [task('a')]))
    u.setAccount({ ...OWNER, email: 'someone.else@example.com' })
    await u.sync.sync()
    expect(u.rec()).toBeNull()
    expect(u.sync.getStatus().on).toBe(false)
    expect(u.live.tasks).toHaveLength(1)
  })

  it('does nothing while the page is hidden, or while another tab holds the lock', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.setVisible(false)
    const gets = t.server.gets
    await t.sync.sync()
    expect(t.server.gets).toBe(gets)
    const locked = setup(initialState(), { locks: { request: (_n, _o, cb) => cb(null) } })
    locked.store.set(SYNC_KEY, JSON.stringify({ v: 1, on: true, sub: OWNER.email, rev: R0, base: initialState(), client: 'client-aaaa' }))
    await locked.sync.sync()
    expect(locked.server.gets).toBe(0)
  })

  it('takes the lock for a round when it is free', async () => {
    const names: string[] = []
    const t = setup(initialState(), { locks: { request: (n, _o, cb) => { names.push(n); return cb({}) } } })
    await t.sync.begin()
    await t.sync.sync()
    expect(names).toEqual(['unstuck:plansync'])
  })

  it('reads rev and base fresh from storage (another tab wrote them)', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    // Another tab uploaded and saved rev 2 with its own plan as the base.
    const other = syncPayload(R.addTasks(t.live, [task('b')]))
    t.server.rev = R0 + 1
    t.server.state = other
    t.store.set(SYNC_KEY, JSON.stringify({ v: 1, on: true, sub: OWNER.email, rev: R0 + 1, base: other, client: 'client-aaaa' }))
    t.live = other
    const puts = t.server.puts
    await t.sync.sync()
    expect(t.server.puts).toBe(puts)
  })

  it('does nothing when not turned on', async () => {
    const t = setup(initialState())
    await t.sync.sync()
    expect(t.server.gets).toBe(0)
  })
})

describe('turning off', () => {
  it('deletes the copy on the server, then turns off', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    expect(await t.sync.disable(true)).toEqual({ ok: true })
    expect(t.server.deletes).toBe(1)
    expect(t.server.state).toBeNull()
    expect(t.rec()).toBeNull()
    expect(t.live.tasks).toHaveLength(1)
  })

  it('stays on if the server copy could not be deleted', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.server.down = true
    const r = await t.sync.disable(true)
    expect(r.ok).toBe(false)
    expect(t.rec()).not.toBeNull()
    expect(t.sync.getStatus().on).toBe(true)
  })
})

describe('link code', () => {
  it('asks the server for a code', async () => {
    const t = await turnedOn(initialState())
    expect(await t.sync.linkCode()).toEqual({ ok: true, code: 'ABCDE23456' })
    t.server.down = true
    expect((await t.sync.linkCode()).ok).toBe(false)
  })
})

const logged = (s: AppState) => s.workLog.reduce((n, w) => n + w.minutes, 0)

describe('knowing whether an upload arrived', () => {
  it('+10 uploaded, the answer lost, then +5 on top: 15, not 25', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.live = R.logChunkTime(t.live, { chunkId: 'a-c', minutes: 10, date: D })
    t.server.loseReply = true
    await t.sync.sync()
    expect(t.rec()?.pending).toBeDefined() // still waiting to hear
    expect(t.server.rev).toBe(R0 + 1) // it did arrive
    t.live = R.logChunkTime(t.live, { chunkId: 'a-c', minutes: 5, date: D })
    await t.sync.sync()
    expect(logged(t.live)).toBe(15)
    expect(logged(t.server.state as AppState)).toBe(15)
    expect(t.rec()?.pending).toBeUndefined()
    expect(t.rec()?.rev).toBe(t.server.rev)
  })

  it('an upload that never arrived is not counted as saved: the old base is kept', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.live = R.logChunkTime(t.live, { chunkId: 'a-c', minutes: 10, date: D })
    t.server.putDown = true
    await t.sync.sync()
    expect(t.rec()?.pending).toBeDefined()
    t.server.putDown = false
    // Someone else added 7 meanwhile.
    t.server.rev = R0 + 1
    t.server.state = syncPayload(R.logChunkTime(R.addTasks(initialState(), [task('a')]), { chunkId: 'a-c', minutes: 7, date: D }))
    await t.sync.sync()
    expect(logged(t.live)).toBe(17)
    expect(logged(t.server.state as AppState)).toBe(17)
    expect(t.rec()?.pending).toBeUndefined()
  })

  it('after a lost answer the next step is a GET, never a new PUT', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.live = R.logChunkTime(t.live, { chunkId: 'a-c', minutes: 10, date: D })
    t.server.loseReply = true
    await t.sync.sync()
    const order: string[] = []
    const orig = t.server.handler
    t.server.handler = async (url, init) => {
      order.push(init?.method ?? 'GET')
      return orig(url, init)
    }
    await t.sync.sync()
    expect(order[0]).toBe('GET')
    expect(order.filter((m) => m === 'PUT')).toHaveLength(0) // nothing new to send
  })

  it('writes the pending upload before sending, and sends nothing if that write fails', async () => {
    const limit = { max: 1e9 }
    const t = setup(R.addTasks(initialState(), [task('a')]), { limit })
    await t.sync.begin()
    t.live = R.logChunkTime(t.live, { chunkId: 'a-c', minutes: 10, date: D })
    let seenPending = false
    const orig = t.server.handler
    t.server.handler = async (url, init) => {
      if (init?.method === 'PUT') seenPending = t.rec()?.pending?.put === (JSON.parse(String(init.body)) as { put: string }).put
      return orig(url, init)
    }
    await t.sync.sync()
    expect(seenPending).toBe(true)
    // Now the browser has no room for the record.
    t.live = R.logChunkTime(t.live, { chunkId: 'a-c', minutes: 5, date: D })
    limit.max = 10
    const puts = t.server.puts
    await t.sync.sync()
    expect(t.server.puts).toBe(puts)
    expect(logged(t.live)).toBe(15)
  })

  it('a full browser never adds the other device\'s minutes twice: no record, no merge', async () => {
    const limit = { max: 1e9 }
    const t = setup(R.addTasks(initialState(), [task('a'), task('b')]), { limit })
    await t.sync.begin()
    // The Mac logs 30 minutes; this browser has an unsent 10 on something else and no room for the record.
    t.server.state = syncPayload(R.logChunkTime(t.server.state as AppState, { chunkId: 'a-c', minutes: 30, date: D }))
    t.server.rev += 1
    t.live = R.logChunkTime(t.live, { chunkId: 'b-c', minutes: 10, date: D })
    const sum = (s: AppState, id: string) => s.workLog.filter((w) => w.chunkId === id).reduce((n, w) => n + w.minutes, 0)
    limit.max = 10
    for (let i = 0; i < 4; i++) await t.sync.sync()
    expect(sum(t.live, 'a-c')).toBe(0)
    limit.max = 1e9
    for (let i = 0; i < 3; i++) await t.sync.sync()
    expect([sum(t.live, 'a-c'), sum(t.live, 'b-c')]).toEqual([30, 10])
    expect([sum(t.server.state as AppState, 'a-c'), sum(t.server.state as AppState, 'b-c')]).toEqual([30, 10])
  })

  it('sends ids that the server accepts, a new client id after turning off and on, and clears pending when turned off', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    const first = t.rec()!.client
    expect(first).toMatch(/^[a-z0-9-]{8,40}$/)
    t.live = R.logChunkTime(t.live, { chunkId: 'a-c', minutes: 10, date: D })
    t.server.loseReply = true
    await t.sync.sync()
    expect(t.server.last.at(-1)!.client).toBe(first)
    expect(t.server.last.at(-1)!.put).toMatch(/^[a-z0-9-]{8,40}$/)
    await t.sync.disable(false)
    expect(t.rec()).toBeNull()
    await t.sync.begin()
    expect(t.rec()!.client).not.toBe(first)
    expect(t.rec()!.pending).toBeUndefined()
  })

  it('a different account clears pending along with the record', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.live = R.logChunkTime(t.live, { chunkId: 'a-c', minutes: 10, date: D })
    t.server.loseReply = true
    await t.sync.sync()
    t.setAccount({ ...OWNER, email: 'someone.else@example.com' })
    t.sync.checkAccount()
    expect(t.rec()).toBeNull()
  })

  it('a 409 that says our upload was saved does not count it twice', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.live = R.logChunkTime(t.live, { chunkId: 'a-c', minutes: 10, date: D })
    // Our upload is saved, then the Mac adds 7 before the answer reaches us: the 409 carries lastPut.
    const orig = t.server.handler
    let first = true
    t.server.handler = async (url, init) => {
      if (init?.method === 'PUT' && first) {
        first = false
        const res = await orig(url, init) // saved (rev + 1)
        void res
        t.server.rev++
        t.server.state = syncPayload(R.logChunkTime(R.logChunkTime(R.addTasks(initialState(), [task('a')]), { chunkId: 'a-c', minutes: 10, date: D }), { chunkId: 'a-c', minutes: 7, date: D }))
        return new Response(JSON.stringify({ rev: t.server.rev, state: t.server.state, lastPut: t.server.lastPuts.get(t.rec()!.client) }), { status: 409 })
      }
      return orig(url, init)
    }
    await t.sync.sync()
    expect(logged(t.live)).toBe(17)
    expect(logged(t.server.state as AppState)).toBe(17)
  })
})

describe('a server that was started over', () => {
  it('a lower rev than ours turns sync off here and keeps the plan', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.server.rev = R0 - 5
    t.server.state = syncPayload(R.addTasks(initialState(), [task('other')]))
    await t.sync.sync()
    expect(t.rec()).toBeNull()
    expect(t.sync.getStatus().on).toBe(false)
    expect(t.live.tasks.map((x) => x.id)).toEqual(['a'])
  })
})

describe('a merged plan that is not valid', () => {
  it('is not applied and not uploaded; sync pauses', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    const broken: AppState = { ...t.live, tasks: t.live.tasks.map((x) => ({ ...x, due: 'not a date' })) }
    t.live = broken
    const puts = t.server.puts
    await t.sync.sync()
    expect(t.server.puts).toBe(puts)
    expect(t.live).toBe(broken)
    expect(t.applied).toHaveLength(0)
    expect(t.sync.getStatus().phase).toBe('paused')
  })
})

describe('the browser is out of space', () => {
  it('turns sync off here with a plain note and keeps the plan', async () => {
    const t = await turnedOn(R.addTasks(initialState(), [task('a')]))
    t.sync.storageFull()
    expect(t.rec()).toBeNull()
    expect(t.sync.getStatus()).toMatchObject({ on: false, note: 'This browser is out of space, so syncing stopped here. Your plan is safe.' })
    expect(t.live.tasks).toHaveLength(1)
  })
})
