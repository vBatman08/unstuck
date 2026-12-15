import { describe, expect, it } from 'vitest'
import { createD1Store } from './store-d1.ts'
import type { D1Database, D1Result, D1Statement } from './types.ts'

/** A thin D1-shaped adapter over an in-memory SQLite database, so the store's real SQL runs. */
interface Sqlite {
  exec(sql: string): void
  prepare(sql: string): { get(...a: unknown[]): unknown; run(...a: unknown[]): { changes: number | bigint } }
}
// Loaded by a computed name so the type checker (which has no Node typings here) does not need node:sqlite.
const sqliteName = 'node:sqlite'
const { DatabaseSync } = (await import(/* @vite-ignore */ sqliteName)) as { DatabaseSync: new (path: string) => Sqlite }

function fakeD1(setupSql?: string): D1Database {
  const raw = new DatabaseSync(':memory:')
  if (setupSql) raw.exec(setupSql)
  const make = (sql: string, args: unknown[] = []): D1Statement => ({
    bind: (...v) => make(sql, v),
    async first<T>() {
      return (raw.prepare(sql).get(...(args as never[])) as T | undefined) ?? null
    },
    async run(): Promise<D1Result> {
      const r = raw.prepare(sql).run(...(args as never[]))
      return { meta: { changes: Number(r.changes) } }
    },
  })
  return {
    prepare: (sql) => make(sql),
    async batch(stmts) {
      raw.exec('BEGIN')
      try {
        const out: D1Result[] = []
        for (const s of stmts) out.push(await s.run())
        raw.exec('COMMIT')
        return out
      } catch (e) {
        raw.exec('ROLLBACK')
        throw e
      }
    },
  }
}

const N = 1000

describe('D1 store SQL (real SQLite)', () => {
  it('plans: insert, compare-and-set, stale base, delete', async () => {
    const s = createD1Store(fakeD1())
    expect(await s.getPlan('a')).toBeNull()
    expect(await s.putPlan('a', 0, '{"x":1}', 't1', 'client-aaaa', 'put-1-aaaa', N)).toBe(N)
    expect(await s.putPlan('a', 0, '{"x":2}', 't2', 'client-aaaa', 'put-2-aaaa', N)).toBeNull()
    expect(await s.putPlan('a', N + 5, '{"x":2}', 't2', 'client-aaaa', 'put-2-aaaa', N)).toBeNull()
    expect(await s.putPlan('a', N, '{"x":3}', 't3', 'client-aaaa', 'put-3-aaaa', N)).toBe(N + 1)
    expect(await s.getPlan('a')).toEqual({ rev: N + 1, data: '{"x":3}', updated: 't3', lastPut: null })
    expect(await s.putPlan('zz', N, '{}', 't', 'client-aaaa', 'put-4-aaaa', N)).toBeNull() // base > 0 with nothing saved
    expect(await s.getPlan('zz')).toBeNull()
    await s.deletePlan('a')
    expect(await s.getPlan('a')).toBeNull()
  })
  it('revisions never repeat after a delete', async () => {
    const s = createD1Store(fakeD1())
    expect(await s.putPlan('a', 0, '{}', 't', 'client-aaaa', 'put-1-aaaa', 1000)).toBe(1000)
    expect(await s.putPlan('a', 1000, '{}', 't', 'client-aaaa', 'put-2-aaaa', 1001)).toBe(1001)
    await s.deletePlan('a')
    expect(await s.putPlan('a', 1001, '{}', 't', 'client-aaaa', 'put-3-aaaa', 2000)).toBeNull() // old base refused
    expect(await s.putPlan('a', 0, '{}', 't', 'client-aaaa', 'put-3-aaaa', 2000)).toBe(2000)
    expect((await s.getPlan('a'))?.rev).toBe(2000)
  })
  it('puts: first save and second save record it, a refused save leaves it alone, clients are kept apart', async () => {
    const s = createD1Store(fakeD1())
    const last = async (c: string) => (await s.getPlan('a', c))?.lastPut ?? null
    expect(await s.putPlan('a', 0, '{}', 't', 'client-aaaa', 'put-1-aaaa', N)).toBe(N)
    expect(await last('client-aaaa')).toBe('put-1-aaaa')
    expect(await s.putPlan('a', N, '{}', 't', 'client-bbbb', 'put-2-bbbb', N)).toBe(N + 1)
    expect(await last('client-aaaa')).toBe('put-1-aaaa')
    expect(await last('client-bbbb')).toBe('put-2-bbbb')
    expect(await last('client-cccc')).toBeNull()
    expect(await s.putPlan('a', N, '{}', 't', 'client-aaaa', 'put-3-aaaa', N)).toBeNull() // 409: nothing recorded
    expect(await s.putPlan('a', 0, '{}', 't', 'client-cccc', 'put-3-cccc', N)).toBeNull()
    expect(await last('client-aaaa')).toBe('put-1-aaaa')
    expect(await last('client-cccc')).toBeNull()
    expect(await s.putPlan('a', N + 1, '{}', 't', 'client-aaaa', 'put-4-aaaa', N)).toBe(N + 2)
    expect(await last('client-aaaa')).toBe('put-4-aaaa')
    expect(await last('client-bbbb')).toBe('put-2-bbbb')
    expect(await last('x"]; DROP')).toBeNull() // not a valid id: never used as a path
  })
  it('puts: past 8,000 characters the 20 most recently saving other clients are kept', async () => {
    const db = fakeD1()
    const s = createD1Store(db)
    const id = (i: number) => `client-${String(i).padStart(4, '0')}-${'x'.repeat(20)}`
    const put = (i: number) => `put-${String(i).padStart(4, '0')}-${'y'.repeat(20)}`
    await s.putPlan('a', 0, '{}', 't', id(0), put(0), N)
    let rev = N
    const save = async (i: number) => { rev = (await s.putPlan('a', rev, '{}', 't', id(i), put(i), N))! }
    const size = async () => (await db.prepare('SELECT puts FROM plan_sync WHERE sub = ?').bind('a').first<{ puts: string }>())!.puts.length
    let n = 0
    while ((await size()) <= 8000) await save(++n)
    await save(0) // the oldest client saves again, so it counts as recent from here on
    expect((await s.getPlan('a', id(0)))?.lastPut).toBe(put(0))
    expect((await s.getPlan('a', id(n)))?.lastPut).toBe(put(n))
    expect((await s.getPlan('a', id(n - 19)))?.lastPut).toBe(put(n - 19))
    expect((await s.getPlan('a', id(n - 20)))?.lastPut).toBeNull()
    while ((await size()) <= 8000) await save(++n)
    await save(++n)
    expect(await size()).toBeLessThan(2000)
    expect((await s.getPlan('a', id(n)))?.lastPut).toBe(put(n))
    expect((await s.getPlan('a', id(n - 20)))?.lastPut).toBe(put(n - 20))
  })
  it('an already-deployed database with the old empty plans table gets plan_sync and loses the old table', async () => {
    const db = fakeD1('CREATE TABLE plans (sub TEXT PRIMARY KEY, rev INTEGER, data TEXT, updated TEXT)')
    const s = createD1Store(db)
    expect(await s.putPlan('a', 0, '{"x":1}', 't', 'client-aaaa', 'put-1-aaaa', N)).toBe(N)
    expect((await s.getPlan('a', 'client-aaaa'))?.lastPut).toBe('put-1-aaaa')
    expect(await db.prepare("SELECT name FROM sqlite_master WHERE name = 'plans'").first()).toBeNull()
  })
  it('links: replace, claim once, expiry, cleanup', async () => {
    const s = createD1Store(fakeD1())
    await s.createLink('a', 'h1', 1000, 0)
    await s.createLink('a', 'h2', 1000, 0)
    expect(await s.claimLink('h1', 1)).toBeNull()
    expect(await s.claimLink('h2', 1000)).toBeNull() // exp must be after now
    await s.createLink('a', 'h3', 5000, 0)
    expect(await s.claimLink('h3', 10)).toBe('a')
    expect(await s.claimLink('h3', 10)).toBeNull()
    await s.createLink('a', 'h4', 100, 0)
    await s.createLink('b', 'h5', 9000, 500) // drops the expired h4
    expect(await s.claimLink('h4', 50)).toBeNull()
    expect(await s.claimLink('h5', 50)).toBe('b')
  })
  it('deleteAccount clears plans and links; counters still work', async () => {
    const s = createD1Store(fakeD1())
    await s.createAccount({ sub: 'a', email: 'a@x.com', code: 'C1', created: '2026-01-01' })
    await s.putPlan('a', 0, '{}', 't', 'client-aaaa', 'put-1-aaaa', N)
    await s.createLink('a', 'h', 9000, 0)
    await s.deleteAccount('a')
    expect(await s.getPlan('a')).toBeNull()
    expect(await s.claimLink('h', 1)).toBeNull()
    expect(await s.getAccount('a')).toBeNull()
  })
  it('counters: increment, decrement never below zero', async () => {
    const s = createD1Store(fakeD1())
    expect(await s.incrementAndGet('k', 'd')).toBe(1)
    expect(await s.incrementAndGet('k', 'd')).toBe(2)
    await s.decrementCount('k', 'd')
    expect(await s.getCount('k', 'd')).toBe(1)
    await s.decrementCount('k', 'd')
    await s.decrementCount('k', 'd')
    expect(await s.getCount('k', 'd')).toBe(0)
  })
})
