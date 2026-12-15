// Shared types for the API. Web-standard APIs only, so the same code runs in Cloudflare and in Node.

/** The small part of Cloudflare's D1 API that the store uses (so no extra type package is needed). */
export interface D1Result {
  results?: unknown[]
  meta?: { changes?: number }
}
export interface D1Statement {
  bind(...values: unknown[]): D1Statement
  first<T = Record<string, unknown>>(): Promise<T | null>
  run(): Promise<D1Result>
}
export interface D1Database {
  prepare(query: string): D1Statement
  batch(statements: D1Statement[]): Promise<D1Result[]>
}

export interface Env {
  GOOGLE_CLIENT_ID?: string
  SESSION_SECRET?: string
  KOFI_VERIFICATION_TOKEN?: string
  /** Comma-separated origins allowed to call the API cross-origin. */
  ALLOWED_ORIGINS?: string
  /** Comma-separated emails (any case) of owner accounts: supporters with no end. Set only in Cloudflare. */
  OWNER_EMAILS?: string
  DB?: D1Database
}

export interface Account {
  sub: string
  email: string
  code: string
  /** YYYY-MM-DD */
  created: string
}

export interface Store {
  getAccount(sub: string): Promise<Account | null>
  getAccountByCode(code: string): Promise<Account | null>
  createAccount(account: Account): Promise<void>
  /** Changes the account email and moves its donations to the new address in one step. */
  setEmail(sub: string, email: string): Promise<void>
  /** Removes the account, donations credited to its email, and its counters. */
  deleteAccount(sub: string): Promise<void>
  /** Returns false if this transaction id was already recorded. */
  addDonation(txid: string, email: string, date: string): Promise<boolean>
  /** Latest donation date (YYYY-MM-DD) credited to this email, or null. */
  lastDonation(email: string): Promise<string | null>
  getCount(key: string, day: string): Promise<number>
  /** Atomically adds one and returns the new count for this key and day. */
  incrementAndGet(key: string, day: string): Promise<number>
  /** Gives one back (never below zero). */
  decrementCount(key: string, day: string): Promise<void>
  /** Deletes counter rows for days before `day`. */
  purgeCountersBefore(day: string): Promise<void>
  /** The saved plan (data is the stored JSON text), or null. */
  getPlan(sub: string, client?: string): Promise<StoredPlan | null>
  /** Atomic compare-and-set: stores only if the saved revision equals `base` (0 = nothing saved). The same statement records `put` as the client's last accepted upload. Base 0 stores revision `nowMs` (so numbers never repeat after a delete); later saves add 1. Returns the new revision, or null when the base was stale (nothing recorded). `client` and `put` must already be validated. */
  putPlan(sub: string, base: number, data: string, updated: string, client: string, put: string, nowMs: number): Promise<number | null>
  deletePlan(sub: string): Promise<void>
  /** Makes `hash` the account's only live link code (replacing any earlier one) and drops expired rows. `exp` is epoch ms. */
  createLink(sub: string, hash: string, exp: number, nowMs: number): Promise<void>
  /** Atomically deletes the code if it exists and has not expired; returns its account, or null. */
  claimLink(hash: string, nowMs: number): Promise<string | null>
}

export interface StoredPlan {
  rev: number
  data: string
  updated: string
  /** Last accepted put id of the `client` asked about, or null. */
  lastPut: string | null
}

export interface GoogleKeys {
  keys: Array<JsonWebKey & { kid?: string }>
  maxAgeSeconds: number
}

export interface Deps {
  /** Milliseconds since the epoch. */
  now: () => number
  randomBytes: (n: number) => Uint8Array
  fetchKeys: () => Promise<GoogleKeys>
  fetch: typeof fetch
}

export interface SessionInfo {
  token: string
  email: string
  supporterUntil: string | null
  code: string
  owner?: true
}
