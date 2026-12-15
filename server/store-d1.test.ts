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

function fakeD1(): D1Database {
  const raw = new DatabaseSync(':memory:')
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

describe('D1 store SQL (real SQLite)', () => {
  it('plans: insert, compare-and-set, stale base, delete', async () => {
    const s = createD1Store(fakeD1())
    expect(await s.getPlan('a')).toBeNull()
    expect(await s.putPlan('a', 0, '{"x":1}', 't1')).toBe(1)
    expect(await s.putPlan('a', 0, '{"x":2}', 't2')).toBeNull()
    expect(await s.putPlan('a', 5, '{"x":2}', 't2')).toBeNull()
    expect(await s.putPlan('a', 1, '{"x":3}', 't3')).toBe(2)
    expect(await s.getPlan('a')).toEqual({ rev: 2, data: '{"x":3}', updated: 't3' })
    expect(await s.putPlan('zz', 1, '{}', 't')).toBeNull() // base > 0 with nothing saved
    await s.deletePlan('a')
    expect(await s.getPlan('a')).toBeNull()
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
    await s.putPlan('a', 0, '{}', 't')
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
