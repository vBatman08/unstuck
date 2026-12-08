import type { Store } from './types.ts'

export const FREE_LIMIT = 3
export const SUPPORTER_LIMIT = 100
/** Failed tries (a link that gave no calendar) allowed per day: per account when signed in, per network when not. They do not use up the daily checks. */
export const FAILED_LIMIT_ACCOUNT = 20
export const FAILED_LIMIT_NETWORK = 40
/** Ceiling for everyone behind one address when each device sends its own id (shared school or campus Wi-Fi). */
export const NETWORK_LIMIT = 60

export const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10)

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10)
}

/** SHA-256 of secret + ip, hex. The raw address is never stored. */
export async function hashIp(secret: string, ip: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret + ip))
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Address used for the free bucket: IPv6 collapses to its /64 prefix, since one connection owns the whole block. */
export function normaliseIp(ip: string): string {
  return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') + '::/64' : ip
}

/** A client-chosen random id (letters, digits, - _). Anything else is ignored. */
export const cleanDeviceId = (v: string | null): string | null => (v && /^[A-Za-z0-9_-]{8,64}$/.test(v) ? v : null)

/** Adds one to the key's count for today and returns the new count (atomic in the store). */
export const bump = (store: Store, key: string, nowMs: number): Promise<number> => store.incrementAndGet(key, dayOf(nowMs))

/** Drops counter rows older than yesterday. */
export const purgeOld = (store: Store, nowMs: number): Promise<void> => store.purgeCountersBefore(addDays(dayOf(nowMs), -1))

/** Gives one check back. */
export const unbump = (store: Store, key: string, nowMs: number): Promise<void> => store.decrementCount(key, dayOf(nowMs))
