import type { Account, D1Database, Store } from './types.ts'

// Tables are created lazily, once per isolate per database object.
const ready = new WeakMap<D1Database, Promise<void>>()

function init(db: D1Database): Promise<void> {
  let p = ready.get(db)
  if (!p) {
    p = db
      .batch([
        db.prepare('CREATE TABLE IF NOT EXISTS accounts (sub TEXT PRIMARY KEY, email TEXT NOT NULL, code TEXT NOT NULL UNIQUE, created TEXT NOT NULL)'),
        db.prepare('CREATE TABLE IF NOT EXISTS donations (txid TEXT PRIMARY KEY, email TEXT NOT NULL, date TEXT NOT NULL)'),
        db.prepare('CREATE INDEX IF NOT EXISTS donations_email ON donations (email)'),
        db.prepare('CREATE TABLE IF NOT EXISTS counters (key TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (key, day))'),
      ])
      .then(() => undefined)
    p.catch(() => ready.delete(db)) // allow a retry if the first attempt failed
    ready.set(db, p)
  }
  return p
}

export function createD1Store(db: D1Database): Store {
  const q = async (sql: string, ...args: unknown[]) => {
    await init(db)
    return db.prepare(sql).bind(...args)
  }
  return {
    async getAccount(sub) {
      return (await (await q('SELECT sub, email, code, created FROM accounts WHERE sub = ?', sub)).first<Account>()) ?? null
    },
    async getAccountByCode(code) {
      return (await (await q('SELECT sub, email, code, created FROM accounts WHERE code = ?', code)).first<Account>()) ?? null
    },
    async createAccount(a) {
      await (await q('INSERT INTO accounts (sub, email, code, created) VALUES (?, ?, ?, ?)', a.sub, a.email, a.code, a.created)).run()
    },
    async setEmail(sub, email) {
      await init(db)
      const a = await db.prepare('SELECT email FROM accounts WHERE sub = ?').bind(sub).first<{ email: string }>()
      if (!a) return
      await db.batch([
        db.prepare('UPDATE donations SET email = ? WHERE email = ?').bind(email, a.email),
        db.prepare('UPDATE accounts SET email = ? WHERE sub = ?').bind(email, sub),
      ])
    },
    async deleteAccount(sub) {
      await init(db)
      const a = await db.prepare('SELECT email FROM accounts WHERE sub = ?').bind(sub).first<{ email: string }>()
      const stmts = [
        db.prepare('DELETE FROM counters WHERE key = ?').bind(`a:${sub}`),
        db.prepare('DELETE FROM accounts WHERE sub = ?').bind(sub),
      ]
      if (a) stmts.unshift(db.prepare('DELETE FROM donations WHERE email = ?').bind(a.email))
      await db.batch(stmts)
    },
    async addDonation(txid, email, date) {
      const r = await (await q('INSERT OR IGNORE INTO donations (txid, email, date) VALUES (?, ?, ?)', txid, email, date)).run()
      return (r.meta?.changes ?? 0) > 0
    },
    async lastDonation(email) {
      const r = await (await q('SELECT MAX(date) AS d FROM donations WHERE email = ?', email)).first<{ d: string | null }>()
      return r?.d ?? null
    },
    async getCount(key, day) {
      const r = await (await q('SELECT n FROM counters WHERE key = ? AND day = ?', key, day)).first<{ n: number }>()
      return r?.n ?? 0
    },
    async incrementAndGet(key, day) {
      const r = await (
        await q('INSERT INTO counters (key, day, n) VALUES (?, ?, 1) ON CONFLICT (key, day) DO UPDATE SET n = n + 1 RETURNING n', key, day)
      ).first<{ n: number }>()
      return r?.n ?? 1
    },
    async decrementCount(key, day) {
      await (await q('UPDATE counters SET n = MAX(n - 1, 0) WHERE key = ? AND day = ?', key, day)).run()
    },
    async purgeCountersBefore(day) {
      await (await q('DELETE FROM counters WHERE day < ?', day)).run()
    },
  }
}
