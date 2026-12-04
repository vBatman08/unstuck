// Website bridge protocol: key names, freshness rule and the small validators. Pure functions.
// extension/public/bridge.js cannot import, so it repeats the want and session checks; bridge.test.ts
// runs that script against these same rules.
import { parseStoredSession } from '../../lib/account'
import type { Account } from '../../lib/account'
import { normalizeState } from '../../lib/backup'
import type { AppState } from '../../types'

export const WANT_KEY = 'bridge:want'
export const PLAN_KEY = 'bridge:plan'
export const ACCOUNT_HANDOVER_KEY = 'bridge:account'
/** Extension page's own localStorage: when the person last pressed a "use the website" button. */
export const ASKED_KEY = 'unstuck:bridge-asked'

export const BRIDGE_TTL_MS = 10 * 60 * 1000
const SKEW_MS = 60 * 1000

export type BridgeWhat = 'plan' | 'account'

export interface Want {
  what: BridgeWhat
  at: number
}
export interface Handover {
  at: number
  json: string | null
}

const isRec = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/** True when a timestamp is not older than ten minutes and not (much) in the future. */
export function isFresh(at: unknown, now: number): boolean {
  return typeof at === 'number' && Number.isFinite(at) && now - at <= BRIDGE_TTL_MS && at <= now + SKEW_MS
}

/** The want the extension wrote, or null when malformed or too old. */
export function parseWant(v: unknown, now: number): Want | null {
  if (!isRec(v) || (v.what !== 'plan' && v.what !== 'account') || !isFresh(v.at, now)) return null
  return { what: v.what, at: v.at as number }
}

/** What bridge.js handed over: `json` is the page's stored text or null. Null when malformed or too old. */
export function parseHandover(v: unknown, now: number): Handover | null {
  if (!isRec(v) || !isFresh(v.at, now)) return null
  if (v.json !== null && typeof v.json !== 'string') return null
  return { at: v.at as number, json: v.json }
}

/** The same rule bridge.js uses before handing a session over: JSON with a non-empty string token. */
export function hasToken(raw: unknown): boolean {
  if (typeof raw !== 'string') return false
  try {
    const o: unknown = JSON.parse(raw)
    return isRec(o) && typeof o.token === 'string' && o.token !== ''
  } catch {
    return false
  }
}

/** A person may only adopt a session or plan after asking for it in this browser within ten minutes. */
export function wasAsked(askedRaw: string | null, what: BridgeWhat, now: number): boolean {
  if (!askedRaw) return false
  try {
    return parseWant(JSON.parse(askedRaw), now)?.what === what
  } catch {
    return false
  }
}

/** Take the "asked" marker for good: read it, clear it, and say whether it was there and fresh for `what`. Only the first of several open pages gets true. */
export function claimAsked(read: () => string | null, clear: () => void, what: BridgeWhat, now: number): boolean {
  const raw = read()
  clear()
  return wasAsked(raw, what, now)
}

export type PlanReading = { kind: 'none' } | { kind: 'plan'; state: AppState }

/** Read a handed-over plan. No plan found, unreadable text and a wrong shape all come out as "none". */
export function readPlan(h: Handover): PlanReading {
  if (h.json === null) return { kind: 'none' }
  try {
    const r = normalizeState(JSON.parse(h.json))
    return r.ok ? { kind: 'plan', state: r.state } : { kind: 'none' }
  } catch {
    return { kind: 'none' }
  }
}

/** Read a handed-over session with the same parser the saved session uses. */
export function readAccount(h: Handover): Account | null {
  return parseStoredSession(h.json)
}

const tasks = (n: number) => `${n} ${n === 1 ? 'task' : 'tasks'}`

/** Text of the replace-the-plan question. */
export function replaceQuestion(theirs: number, mine: number): string {
  return `Replace the plan in this extension with the one from the website? The website plan has ${tasks(theirs)}. The plan here has ${tasks(mine)}.`
}
