import type { Account, StoredPlan, Store } from './types.ts'

export function createMemoryStore(): Store {
  const accounts = new Map<string, Account>()
  const donations = new Map<string, { email: string; date: string }>()
  const counters = new Map<string, number>()
  const plans = new Map<string, Omit<StoredPlan, 'lastPut'> & { puts: Record<string, string> }>()
  const links = new Map<string, { sub: string; exp: number }>()
  const ck = (key: string, day: string) => `${day}|${key}`
  return {
    async getAccount(sub) {
      return accounts.get(sub) ?? null
    },
    async getAccountByCode(code) {
      for (const a of accounts.values()) if (a.code === code) return a
      return null
    },
    async createAccount(account) {
      accounts.set(account.sub, { ...account })
    },
    async setEmail(sub, email) {
      const a = accounts.get(sub)
      if (!a) return
      for (const d of donations.values()) if (d.email === a.email) d.email = email
      a.email = email
    },
    async deleteAccount(sub) {
      const a = accounts.get(sub)
      accounts.delete(sub)
      plans.delete(sub)
      for (const [h, l] of links) if (l.sub === sub) links.delete(h)
      if (a) for (const [id, d] of donations) if (d.email === a.email) donations.delete(id)
      for (const k of [...counters.keys()]) if (k.endsWith(`|a:${sub}`)) counters.delete(k)
    },
    async addDonation(txid, email, date) {
      if (donations.has(txid)) return false
      donations.set(txid, { email, date })
      return true
    },
    async lastDonation(email) {
      let best: string | null = null
      for (const d of donations.values()) if (d.email === email && (best === null || d.date > best)) best = d.date
      return best
    },
    async getCount(key, day) {
      return counters.get(ck(key, day)) ?? 0
    },
    async incrementAndGet(key, day) {
      const n = (counters.get(ck(key, day)) ?? 0) + 1
      counters.set(ck(key, day), n)
      return n
    },
    async decrementCount(key, day) {
      const n = counters.get(ck(key, day)) ?? 0
      if (n > 0) counters.set(ck(key, day), n - 1)
    },
    async purgeCountersBefore(day) {
      for (const k of [...counters.keys()]) if (k.slice(0, k.indexOf('|')) < day) counters.delete(k)
    },
     async getPlan(sub, client) {
      const p = plans.get(sub)
      return p ? { rev: p.rev, data: p.data, updated: p.updated, lastPut: (client !== undefined && Object.hasOwn(p.puts, client) ? p.puts[client] : null) ?? null } : null
    },
    async putPlan(sub, base, data, updated, client, put, nowMs) {
      const cur = plans.get(sub)
      if ((cur?.rev ?? 0) !== base) return null
      // Same rule as the SQL: the saving client goes last; past 8,000 characters only the 20 most recent others stay.
      const others = Object.entries(cur?.puts ?? {}).filter(([k]) => k !== client)
      const old = Object.fromEntries(cur && JSON.stringify(cur.puts).length > 8000 ? others.slice(-20) : others)
      plans.set(sub, { rev: base === 0 ? nowMs : base + 1, data, updated, puts: { ...old, [client]: put } })
      return base === 0 ? nowMs : base + 1
    },
    async deletePlan(sub) {
      plans.delete(sub)
    },
    async createLink(sub, hash, exp, nowMs) {
      for (const [h, l] of links) if (l.sub === sub || l.exp <= nowMs) links.delete(h)
      links.set(hash, { sub, exp })
    },
    async claimLink(hash, nowMs) {
      const l = links.get(hash)
      if (!l) return null
      links.delete(hash)
      return l.exp > nowMs ? l.sub : null
    },
  }
}
