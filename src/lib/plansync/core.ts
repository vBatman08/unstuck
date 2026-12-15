// The sync engine for the owner account (SPEC Revision 9, section 3). Pure of React and of the browser:
// everything it touches comes in through `SyncDeps`, so tests drive it with a fake fetch, storage and clock.
//
// How it stays safe:
// - The record in storage (`unstuck:plansync`) holds `rev` and `base`: the last copy the server is known to have.
//   It is read fresh at the start of every round, because other tabs share it.
// - One round = ask the server for news, merge with the live local plan, apply, upload if the payloads differ.
//   The live plan is read again after every await, so a change made while a request was in flight is merged,
//   never overwritten. Applying a plan from the server is a normal store update; the next round sees equal
//   payloads and uploads nothing, so there is no loop.
// - A copy from the server that does not parse is never applied and never overwritten.
import { normalizeState } from '../backup'
import type { AppState } from '../../types'
import { buildRequest } from '../account'
import type { KeyValueStorage } from '../account'
import { mergePlans, samePayload, syncPayload } from './merge'
import { shareStructure } from './share'

import { SYNC_KEY } from './key'
export { SYNC_KEY }
export const LOCK_NAME = 'unstuck:plansync'
const MAX_TRIES = 3

export interface SyncRecord {
  v: 1
  on: true
  /** The account's email: a different account turns sync off. */
  sub: string
  rev: number
  base: AppState
  /** This browser's id, made when sync is turned on. The server remembers each client's last accepted upload. */
  client: string
  /** An upload that was sent (or about to be) and whose answer we do not know yet. */
  pending?: { put: string; state: AppState }
}

export interface SyncAccount {
  token: string
  email: string
  owner: boolean
}

export interface LockManagerLike {
  request<T>(name: string, options: { ifAvailable: true }, callback: (lock: unknown) => Promise<T>): Promise<T>
}

export interface SyncDeps {
  /** False in the extension or a build with no server: nothing ever runs. */
  enabled: boolean
  apiBase: string
  fetch: typeof fetch
  storage: KeyValueStorage | null
  now: () => number
  account: () => SyncAccount | null
  /** The live plan. */
  getState: () => AppState
  /** Put a plan into the live store. */
  setState: (state: AppState) => void
  visible: () => boolean
  locks?: LockManagerLike | null
  /** A fresh random id, [a-z0-9-]{8,40}. */
  randomId?: () => string
}

export type SyncPhase = 'off' | 'idle' | 'syncing' | 'offline' | 'paused'

export interface SyncStatus {
  on: boolean
  phase: SyncPhase
  /** Epoch ms of the last round that went through, this session. */
  lastSyncedAt: number | null
  /** A quiet line for the card. Empty when all is well. */
  note: string
}

export type BeginResult =
  | { kind: 'on' }
  | { kind: 'conflict'; rev: number; remote: AppState }
  | { kind: 'error'; message: string }

export type DoneResult = { ok: true } | { ok: false; message: string }

const OFFLINE_NOTE = "Couldn't reach the server. Your plan is safe here and will sync when it can."
const SIGNED_OUT_NOTE = 'Sync was turned off on this browser because you signed out or switched accounts. Your plan is still here.'
const GONE_NOTE = 'Sync was turned off on another device, so it is off here too. Your plan is still here.'

type Call = { kind: 'ok'; status: number; json: Record<string, unknown> } | { kind: 'net' } | { kind: 'http'; status: number; json: Record<string, unknown> }

const ID = /^[a-z0-9-]{8,40}$/
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0
const isRec = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

function parseRecord(raw: string | null): SyncRecord | null {
  if (!raw) return null
  try {
    const o: unknown = JSON.parse(raw)
    if (!isRec(o) || o.v !== 1 || o.on !== true || typeof o.sub !== 'string' || !isNum(o.rev)) return null
    if (typeof o.client !== 'string' || !ID.test(o.client)) return null
    const base = normalizeState(o.base)
    if (!base.ok) return null
    const rec: SyncRecord = { v: 1, on: true, sub: o.sub, rev: o.rev, base: base.state, client: o.client }
    if (o.pending !== undefined) {
      const p = o.pending
      const st = isRec(p) ? normalizeState(p.state) : null
      if (!isRec(p) || typeof p.put !== 'string' || !ID.test(p.put) || !st || !st.ok) return null
      rec.pending = { put: p.put, state: st.state }
    }
    return rec
  } catch {
    return null
  }
}

/** A state from the server, or null if it does not parse. */
function parseRemote(x: unknown): AppState | null {
  const r = normalizeState(x)
  return r.ok ? r.state : null
}

export interface PlanSync {
  getStatus(): SyncStatus
  subscribe(fn: () => void): () => void
  /** Re-read storage (another tab may have turned sync on or off). */
  refresh(): void
  /** The browser ran out of space: sync turns off here with a plain note. */
  storageFull(): void
  /** Turn sync off here if the signed-in account is not the one it was turned on for. */
  checkAccount(): void
  /** One round: news in, changes out. Safe to call as often as you like. */
  sync(): Promise<void>
  begin(): Promise<BeginResult>
  /** After a conflict from begin(): keep the server's plan here, or replace the server's with this browser's. */
  resolve(choice: 'server' | 'mine', rev: number, remote: AppState): Promise<BeginResult>
  /** Turn sync off. With deleteServer the server's copy is deleted first; if that fails nothing changes. */
  disable(deleteServer: boolean): Promise<DoneResult>
  linkCode(): Promise<{ ok: true; code: string } | { ok: false; message: string }>
}

export function createPlanSync(deps: SyncDeps): PlanSync {
  const listeners = new Set<() => void>()
  let status: SyncStatus = { on: false, phase: 'off', lastSyncedAt: null, note: '' }
  let cachedRaw: string | null = null
  let cachedRec: SyncRecord | null = null
  let pausedFor: string | null = null

  const setStatus = (patch: Partial<SyncStatus>) => {
    const next = { ...status, ...patch }
    if (next.on === status.on && next.phase === status.phase && next.lastSyncedAt === status.lastSyncedAt && next.note === status.note) return
    status = next
    for (const fn of [...listeners]) fn()
  }

  function readRec(): SyncRecord | null {
    if (!deps.enabled || !deps.storage) return null
    let raw: string | null = null
    try {
      raw = deps.storage.getItem(SYNC_KEY)
    } catch {
      return null
    }
    if (raw === cachedRaw) return cachedRec
    cachedRaw = raw
    cachedRec = parseRecord(raw)
    return cachedRec
  }

  function newId(): string {
    const made = deps.randomId?.()
    if (made !== undefined) return made
    const bytes = new Uint8Array(16)
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes)
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
    return Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 24)
  }

  function writeRec(rec: SyncRecord): boolean {
    if (!deps.storage) return false
    try {
      const raw = JSON.stringify(rec)
      deps.storage.setItem(SYNC_KEY, raw)
      cachedRaw = raw
      cachedRec = rec
      return true
    } catch {
      return false
    }
  }

  function removeRec(): void {
    try {
      deps.storage?.removeItem(SYNC_KEY)
    } catch {
      // storage blocked
    }
    cachedRaw = null
    cachedRec = null
  }

  const turnedOff = (note: string) => {
    removeRec()
    pausedFor = null
    setStatus({ on: false, phase: 'off', note })
  }

  async function call(method: string, path: string, token: string, body?: unknown): Promise<Call> {
    try {
      const { url, init } = buildRequest(deps.apiBase, path, { method, token, body })
      const res = await deps.fetch(url, init)
      let json: Record<string, unknown> = {}
      if (res.status !== 204) {
        try {
          const j: unknown = await res.json()
          if (isRec(j)) json = j
        } catch {
          // no body
        }
      }
      return res.ok ? { kind: 'ok', status: res.status, json } : { kind: 'http', status: res.status, json }
    } catch {
      return { kind: 'net' }
    }
  }

  /** What a failed call means for the status line. Returns true if the caller should stop. */
  function handleFailure(c: Call, token: string): void {
    if (c.kind === 'net') return setStatus({ phase: 'offline', note: OFFLINE_NOTE })
    if (c.kind === 'http') {
      if (c.status === 401) {
        pausedFor = token
        return setStatus({ phase: 'paused', note: 'Sync is paused because you were signed out. Sign in again to continue.' })
      }
      if (c.status === 403) {
        pausedFor = token
        return setStatus({ phase: 'paused', note: "Sync is paused because this account can't use it." })
      }
      if (c.status === 413) {
        pausedFor = token
        return setStatus({ phase: 'paused', note: 'Sync is paused because your plan is too big to store. Nothing was lost.' })
      }
    }
    setStatus({ phase: 'offline', note: 'The server had a problem. Your plan is safe here and will sync when it can.' })
  }

  const stillOn = (sub: string): boolean => {
    const rec = readRec()
    return rec !== null && rec.sub === sub
  }

  // ----- one round -----

  async function round(): Promise<void> {
    const rec = readRec()
    if (!rec) {
      setStatus({ on: false, phase: 'off' })
      return
    }
    const acct = deps.account()
    if (!acct || acct.email !== rec.sub) {
      turnedOff(SIGNED_OUT_NOTE)
      return
    }
    setStatus({ on: true })
    if (pausedFor === acct.token) return
    pausedFor = null
    if (!acct.owner) {
      setStatus({ phase: 'paused', note: "Sync is paused because this account can't use it." })
      return
    }
    if (!deps.visible()) return
    const sub = rec.sub
    setStatus({ phase: 'syncing' })

    const client = rec.client
    const g = await call('GET', `/plan?since=${rec.rev}&client=${client}`, acct.token)
    if (g.kind !== 'ok' || !isNum(g.json.rev)) return handleFailure(g.kind === 'ok' ? { kind: 'http', status: 500, json: {} } : g, acct.token)
    if (!stillOn(sub)) return
    // The server's number is lower than ours (or it has nothing): sync was turned off or started over elsewhere.
    if (g.json.rev < rec.rev) {
      turnedOff(GONE_NOTE)
      return
    }
    // Did our last upload arrive? Only the server can say.
    let pending = rec.pending
    let base = pending && g.json.lastPut === pending.put ? pending.state : rec.base
    let remote = base
    let remoteRev = rec.rev
    if (g.json.state !== undefined && g.json.state !== null) {
      const parsed = parseRemote(g.json.state)
      if (!parsed) {
        setStatus({ phase: 'paused', note: "The copy on the server can't be read, so nothing was changed. Update the app and try again." })
        pausedFor = acct.token
        return
      }
      remote = parsed
      remoteRev = g.json.rev
    } else if (g.json.rev !== rec.rev) {
      return handleFailure({ kind: 'http', status: 500, json: {} }, acct.token)
    }
    const stopSaving = () => setStatus({ phase: 'offline', note: "Couldn't save the sync state in this browser." })

    for (let tries = 0; tries < MAX_TRIES + 1; tries++) {
      if (!stillOn(sub)) return
      // Read the live plan now, with nothing awaited between this and putting the merge into the store.
      const local = deps.getState()
      const checked = normalizeState(mergePlans(base, local, remote))
      if (!checked.ok) {
        pausedFor = acct.token
        return setStatus({ phase: 'paused', note: "The merged plan didn't look right, so nothing was changed. Update the app and try again." })
      }
      const merged = shareStructure(local, checked.state)
      // The record is always written BEFORE the merge goes into the store. The other way round, a full browser could keep
      // the merged minutes but not remember merging them, and add them again every few seconds.
      // Saving the plan can drop the record (see saveGuard.ts): then sync is off and nothing more may be written.
      const apply = (): boolean => {
        if (!samePayload(merged, local)) deps.setState(merged)
        return stillOn(sub)
      }
      const payload = syncPayload(merged)
      const known: SyncRecord = { v: 1, on: true, sub, rev: remoteRev, base: syncPayload(remote), client }
      if (samePayload(merged, remote)) {
        const cur = readRec()
        if (cur && (remoteRev !== cur.rev || cur.pending !== undefined || !samePayload(cur.base, remote))) {
          if (!writeRec(known)) return stopSaving()
        }
        if (!apply()) return
        setStatus({ phase: 'idle', note: '', lastSyncedAt: deps.now() })
        return
      }
      // Write down what we are about to send. If that cannot be saved, nothing is sent.
      pending = { put: newId(), state: payload }
      if (!writeRec({ ...known, pending })) return stopSaving()
      if (!apply()) return
      const put = await call('PUT', '/plan', acct.token, { base: remoteRev, state: payload, client, put: pending.put })
      if (put.kind === 'ok' && isNum(put.json.rev)) {
        if (stillOn(sub) && !writeRec({ v: 1, on: true, sub, rev: put.json.rev, base: payload, client })) return stopSaving()
        setStatus({ phase: 'idle', note: '', lastSyncedAt: deps.now() })
        return
      }
      if (put.kind === 'http' && put.status === 409 && isNum(put.json.rev) && put.json.state != null) {
        const parsed = parseRemote(put.json.state)
        if (!parsed) {
          pausedFor = acct.token
          return setStatus({ phase: 'paused', note: "The copy on the server can't be read, so nothing was changed. Update the app and try again." })
        }
        // If the server says our upload was saved after all, it is part of what both sides share.
        base = put.json.lastPut === pending.put ? payload : remote
        remote = parsed
        remoteRev = put.json.rev
        continue
      }
      // No clear answer: the upload stays pending, and the next step is a GET.
      return handleFailure(put.kind === 'ok' ? { kind: 'http', status: 500, json: {} } : put, acct.token)
    }
    setStatus({ phase: 'offline', note: 'The plan changed on another device at the same time. Trying again in a moment.' })
  }

  // ----- serialising -----

  let tail: Promise<unknown> = Promise.resolve()
  const serial = <T,>(fn: () => Promise<T>): Promise<T> => {
    const p = tail.then(fn, fn)
    tail = p.catch(() => undefined)
    return p
  }
  const locked = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    const locks = deps.locks
    if (!locks) return fn()
    return locks.request(LOCK_NAME, { ifAvailable: true }, (lock) => (lock ? fn() : Promise.resolve(undefined)))
  }
  let queued: Promise<void> | null = null
  const sync = (): Promise<void> => {
    if (!deps.enabled) return Promise.resolve()
    if (queued) return queued
    const p: Promise<void> = serial(async () => {
      queued = null
      try {
        await locked(round)
      } catch {
        setStatus({ phase: 'offline', note: OFFLINE_NOTE })
      }
    })
    queued = p
    return p
  }

  // ----- turning on and off -----

  async function begin(): Promise<BeginResult> {
    if (!deps.enabled) return { kind: 'error', message: 'Sync is not available in this version.' }
    return serial(async () => {
      const acct = deps.account()
      if (!acct?.owner) return { kind: 'error', message: 'Sync is only for the owner account.' } as BeginResult
      const g = await call('GET', '/plan?since=0', acct.token)
      if (g.kind !== 'ok' || !isNum(g.json.rev)) return { kind: 'error', message: g.kind === 'net' ? OFFLINE_NOTE : "The server couldn't be asked just now. Try again in a minute." }
      const local = deps.getState()
      if (g.json.state == null) return putFresh(acct, g.json.rev, local)
      const remote = parseRemote(g.json.state)
      if (!remote) return { kind: 'error', message: "The copy on the server can't be read, so nothing was changed." }
      if (samePayload(remote, local)) return turnOn(acct, g.json.rev, remote)
      return { kind: 'conflict', rev: g.json.rev, remote }
    })
  }

  function turnOn(acct: SyncAccount, rev: number, base: AppState, client: string = newId()): BeginResult {
    // A new id for this connection: nothing from an earlier one carries over.
    if (!writeRec({ v: 1, on: true, sub: acct.email, rev, base: syncPayload(base), client })) return { kind: 'error', message: "Couldn't save the sync state in this browser." }
    pausedFor = null
    setStatus({ on: true, phase: 'idle', note: '', lastSyncedAt: deps.now() })
    return { kind: 'on' }
  }

  async function putFresh(acct: SyncAccount, rev: number, local: AppState): Promise<BeginResult> {
    const payload = syncPayload(local)
    const client = newId()
    const put = await call('PUT', '/plan', acct.token, { base: rev, state: payload, client, put: newId() })
    if (put.kind === 'ok' && isNum(put.json.rev)) return turnOn(acct, put.json.rev, payload, client)
    if (put.kind === 'http' && put.status === 409 && isNum(put.json.rev) && put.json.state != null) {
      const remote = parseRemote(put.json.state)
      if (!remote) return { kind: 'error', message: "The copy on the server can't be read, so nothing was changed." }
      return { kind: 'conflict', rev: put.json.rev, remote }
    }
    return { kind: 'error', message: put.kind === 'net' ? OFFLINE_NOTE : put.kind === 'http' && put.status === 413 ? 'Your plan is too big to store on the server.' : "The server couldn't save the plan just now. Try again in a minute." }
  }

  async function resolve(choice: 'server' | 'mine', rev: number, remote: AppState): Promise<BeginResult> {
    return serial(async () => {
      const acct = deps.account()
      if (!acct?.owner) return { kind: 'error', message: 'Sync is only for the owner account.' } as BeginResult
      if (choice === 'server') {
        const local = deps.getState()
        deps.setState(shareStructure(local, mergePlans(null, local, remote)))
        return turnOn(acct, rev, remote)
      }
      return putFresh(acct, rev, deps.getState())
    })
  }

  async function disable(deleteServer: boolean): Promise<DoneResult> {
    return serial(async () => {
      if (deleteServer) {
        const acct = deps.account()
        if (!acct) return { ok: false, message: 'Sign in to delete the copy on the server.' } as DoneResult
        const d = await call('DELETE', '/plan', acct.token)
        if (d.kind === 'net') return { ok: false, message: OFFLINE_NOTE }
        if (d.kind === 'http' && d.status !== 401) return { ok: false, message: "The server couldn't delete the copy just now. Try again in a minute." }
        if (d.kind === 'http') return { ok: false, message: 'You were signed out, so the copy on the server was not deleted. Sign in and try again.' }
      }
      turnedOff('')
      return { ok: true } as DoneResult
    })
  }

  async function linkCode(): Promise<{ ok: true; code: string } | { ok: false; message: string }> {
    const acct = deps.account()
    if (!deps.enabled || !acct?.owner) return { ok: false, message: 'Sync is only for the owner account.' }
    const c = await call('POST', '/link', acct.token)
    if (c.kind === 'ok' && typeof c.json.code === 'string' && c.json.code !== '') return { ok: true, code: c.json.code }
    return { ok: false, message: c.kind === 'net' ? OFFLINE_NOTE : "Couldn't get a code just now. Try again in a minute." }
  }

  /** The browser has no room left to save the plan: stop syncing here (the plan itself stays). */
  function storageFull(): void {
    turnedOff('This browser is out of space, so syncing stopped here. Your plan is safe.')
  }

  function refresh(): void {
    const rec = readRec()
    if (!rec) setStatus({ on: false, phase: 'off' })
    else if (!status.on) setStatus({ on: true, phase: 'idle' })
  }

  function checkAccount(): void {
    const rec = readRec()
    if (!rec) return
    const acct = deps.account()
    if (!acct || acct.email !== rec.sub) turnedOff(SIGNED_OUT_NOTE)
    else {
      if (pausedFor !== null && pausedFor !== acct.token) {
        pausedFor = null
        setStatus({ phase: 'idle', note: '' })
      }
    }
  }

  refresh()

  return {
    getStatus: () => status,
    subscribe(fn) {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    refresh,
    storageFull,
    checkAccount,
    sync,
    begin,
    resolve,
    disable,
    linkCode,
  }
}
