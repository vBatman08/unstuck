// A small, fast simulation: three browsers share one fake server whose answers arrive in random order and are
// sometimes lost. Whatever happens, every device ends up with the same plan and every logged minute counted once.
import { describe, expect, it } from 'vitest'
import { reducers as R } from '../../engine/actions'
import { initialState } from '../../engine/initial'
import type { AppState } from '../../types'
import { createPlanSync } from './core'
import type { PlanSync } from './core'
import { payloadKey } from './merge'

function rng(seed: number) {
  let s = seed >>> 0 || 1
  return () => {
    s ^= s << 13; s >>>= 0
    s ^= s >> 17
    s ^= s << 5; s >>>= 0
    return s / 4294967296
  }
}
const D = '2026-12-14'

async function run(seed: number, loss: number): Promise<string[]> {
  const rand = rng(seed)
  const server = { rev: 0, state: null as unknown, puts: new Map<string, string>() }
  const queue: Array<() => void> = []
  let lossOn = false
  const expected = new Map<string, number>()
  const base = R.addTasks(initialState(), [
    ...['k1', 'k2'].map((id) => ({
      id: `t-${id}`, title: id, kind: 'project' as const, due: '2026-12-20T09:00', originalDue: '2026-12-20T09:00',
      chunks: [{ id, title: id, estMin: 600, loggedMin: 0, done: false }], source: { type: 'manual' as const }, createdOn: '2026-12-01',
    })),
  ])
  const clients = [0, 1, 2].map((idx) => {
    const store = new Map<string, string>()
    const c = { state: base as AppState, sync: null as unknown as PlanSync }
    c.sync = createPlanSync({
      enabled: true, apiBase: '', now: () => 0,
      randomId: () => `id-${seed}-${idx}-${Math.floor(rand() * 1e9)}`,
      storage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) },
      account: () => ({ token: 't', email: 'o@example.com', owner: true }),
      getState: () => c.state, setState: (s) => { c.state = s }, visible: () => true, locks: null,
      fetch: (async (url: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          queue.push(() => {
            const j = (b: unknown, st = 200) => new Response(JSON.stringify(b), { status: st })
            let res: Response
            if ((init?.method ?? 'GET') === 'GET') {
              const q = new URL(url, 'http://x').searchParams
              const lastPut = server.puts.get(q.get('client') ?? '') ?? null
              res = server.state === null ? j({ rev: 0, state: null, lastPut }) : server.rev === Number(q.get('since')) ? j({ rev: server.rev, lastPut }) : j({ rev: server.rev, state: server.state, lastPut })
            } else {
              const b = JSON.parse(String(init!.body)) as { base: number; state: unknown; client: string; put: string }
              if (b.base !== server.rev) res = j({ rev: server.rev, state: server.state, lastPut: server.puts.get(b.client) ?? null }, 409)
              else {
                server.rev = server.rev === 0 ? 1_700_000_000_000 : server.rev + 1
                server.state = b.state
                server.puts.set(b.client, b.put)
                res = j({ rev: server.rev })
              }
            }
            const lost = lossOn && rand() < loss
            queue.push(() => (lost ? reject(new TypeError('lost')) : resolve(res)))
          })
        })) as typeof fetch,
    })
    return c
  })
  const step = async () => {
    const [f] = queue.splice(Math.floor(rand() * queue.length), 1)
    f()
    await new Promise((r) => setTimeout(r, 0))
  }
  const drain = async () => {
    for (let idle = 0; idle < 4; ) {
      if (queue.length === 0) { idle++; await new Promise((r) => setTimeout(r, 0)); continue }
      idle = 0
      await step()
    }
  }
  for (const c of clients) {
    const p = c.sync.begin()
    await drain()
    await p
  }
  lossOn = true
  const pending: Promise<void>[] = []
  for (let i = 0; i < 90; i++) {
    const r = rand()
    const c = clients[Math.floor(rand() * 3)]
    if (r < 0.35) {
      const chunkId = rand() < 0.5 ? 'k1' : 'k2'
      const minutes = rand() < 0.4 ? 10 : 1 + Math.floor(rand() * 40)
      c.state = R.logChunkTime(c.state, { chunkId, minutes, date: D })
      expected.set(chunkId, (expected.get(chunkId) ?? 0) + minutes)
    } else if (r < 0.55) pending.push(c.sync.sync())
    else if (queue.length) await step()
  }
  await drain()
  await Promise.all(pending)
  lossOn = false
  for (let i = 0; i < 8; i++) {
    const ps = clients.map((c) => c.sync.sync())
    await drain()
    await Promise.all(ps)
  }
  const errs: string[] = []
  if (new Set(clients.map((c) => payloadKey(c.state))).size !== 1) errs.push('devices differ')
  if (server.state && payloadKey(server.state as AppState) !== payloadKey(clients[0].state)) errs.push('server differs')
  for (const [id, m] of expected) {
    const got = clients[0].state.workLog.filter((w) => w.chunkId === id).reduce((n, w) => n + w.minutes, 0)
    if (got !== m) errs.push(`${id}: expected ${m}, got ${got}`)
  }
  return errs
}

describe('three devices, lost answers', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('seed %i: nothing is counted twice or lost', async (seed) => {
    expect(await run(seed, 0.15)).toEqual([])
  })
  it('without lost answers too', async () => {
    expect(await run(21, 0)).toEqual([])
  })
})
