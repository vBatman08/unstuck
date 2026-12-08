// Supporter account: the signed-in session, kept in localStorage under `unstuck:account` and never
// inside AppState (so never in a backup file). Free use never touches this file's network code.
import { create } from 'zustand'
import type { StoreApi, UseBoundStore } from 'zustand'
import { API_BASE } from '../config'
import type { ISODate } from '../types'

export interface Account {
  token: string
  email: string
  supporterUntil: ISODate | null
  code: string
  /** True for an owner account (set by the server from its OWNER_EMAILS list). */
  owner?: boolean
}

export const ACCOUNT_KEY = 'unstuck:account'

export interface AccountState {
  account: Account | null
  busy: boolean
  error: string | null
  signIn(credential: string): Promise<void>
  devSignIn(email: string): Promise<void>
  adopt(account: Account): Promise<void>
  refresh(): Promise<void>
  signOut(): void
  deleteAccount(): Promise<void>
}

export interface KeyValueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface AccountDeps {
  apiBase: string
  fetch: typeof fetch
  storage: KeyValueStorage | null
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** True when this build has a server to sign in to. */
export function accountsAvailable(): boolean {
  return API_BASE !== ''
}

/** A supporter is a signed-in account whose supporterUntil is today or later. */
export function isSupporter(a: Account | null, today: ISODate): boolean {
  return a !== null && a.supporterUntil !== null && a.supporterUntil >= today
}

/** Check one server answer's shape. Returns null if anything is off. */
export function parseAccount(v: unknown, fallbackToken?: string): Account | null {
  if (typeof v !== 'object' || v === null) return null
  const o = v as Record<string, unknown>
  const token = typeof o.token === 'string' ? o.token : fallbackToken
  if (typeof token !== 'string' || token === '') return null
  if (typeof o.email !== 'string' || typeof o.code !== 'string') return null
  const until = o.supporterUntil
  if (until !== null && !(typeof until === 'string' && ISO_DATE.test(until))) return null
  return { token, email: o.email, supporterUntil: until, code: o.code, ...(o.owner === true ? { owner: true } : {}) }
}

/** Read the saved session. Anything unreadable or malformed counts as signed out. */
export function parseStoredSession(raw: string | null): Account | null {
  if (!raw) return null
  try {
    return parseAccount(JSON.parse(raw))
  } catch {
    return null
  }
}

/** The pieces of a request to the server. Pure, so it can be tested without a network. */
export function buildRequest(
  apiBase: string,
  path: string,
  opts: { method?: string; token?: string; body?: unknown } = {},
): { url: string; init: RequestInit } {
  const headers: Record<string, string> = {}
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  return {
    url: apiBase + path,
    init: {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      cache: 'no-store',
      credentials: 'omit',
    },
  }
}

const NETWORK_ERROR = "Couldn't reach the server. Check your connection and try again."
const SERVER_ERROR = 'The server sent back something unexpected. Try again in a minute.'

function browserStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** Build an account store. The app uses `useAccount` below; tests pass a fake fetch and storage. */
export function createAccountStore(deps: AccountDeps): UseBoundStore<StoreApi<AccountState>> {
  const save = (a: Account | null) => {
    try {
      if (a) deps.storage?.setItem(ACCOUNT_KEY, JSON.stringify(a))
      else deps.storage?.removeItem(ACCOUNT_KEY)
    } catch {
      // storage blocked: the session just lasts until the tab closes
    }
  }
  // No server in this build: never read a saved session, never send a request.
  let initial: Account | null = null
  try {
    initial = deps.apiBase === '' ? null : parseStoredSession(deps.storage?.getItem(ACCOUNT_KEY) ?? null)
  } catch {
    initial = null
  }

  // Bumped by signOut so a sign-in still in flight cannot bring the account back.
  let signOutCount = 0

  return create<AccountState>()((set, get) => {
    const signedOut = (): Partial<AccountState> => {
      save(null)
      return { account: null }
    }

    async function signInWith(path: string, body: unknown, failure: string) {
      if (deps.apiBase === '' || get().busy) return
      set({ busy: true, error: null })
      const startedAt = signOutCount
      try {
        const { url, init } = buildRequest(deps.apiBase, path, { method: 'POST', body })
        const res = await deps.fetch(url, init)
        if (signOutCount !== startedAt) {
          set({ busy: false })
          return
        }
        if (res.status === 401) {
          set({ busy: false, error: failure })
          return
        }
        const account = res.ok ? parseAccount(await res.json().catch(() => null)) : null
        if (!account) {
          set({ busy: false, error: res.ok ? SERVER_ERROR : failure })
          return
        }
        save(account)
        set({ account, busy: false })
      } catch {
        set({ busy: false, error: NETWORK_ERROR })
      }
    }

    return {
      account: initial,
      busy: false,
      error: null,
      signIn: (credential) => signInWith('/auth/google', { credential }, "Google's sign-in did not go through. Try again."),
      devSignIn: (email) => signInWith('/dev/login', { email }, 'Dev sign-in was refused.'),
      // A session handed over by the website bridge: keep it as signIn would, then check it with the server.
      // The caller makes sure the person asked for this. Bumping signOutCount cancels a sign-in still in flight.
      async adopt(account) {
        if (deps.apiBase === '') return
        signOutCount++
        save(account)
        set({ account, busy: false, error: null })
        await get().refresh()
      },
      async refresh() {
        const current = get().account
        if (deps.apiBase === '' || !current || get().busy) return
        set({ busy: true, error: null })
        try {
          const { url, init } = buildRequest(deps.apiBase, '/me', { token: current.token })
          const res = await deps.fetch(url, init)
          if (get().account?.token !== current.token) {
            set({ busy: false })
            return
          }
          if (res.status === 401) {
            set({ ...signedOut(), busy: false, error: 'You were signed out. Sign in again to continue.' })
            return
          }
          const next = res.ok ? parseAccount(await res.json().catch(() => null), current.token) : null
          if (get().account?.token !== current.token) {
            set({ busy: false })
            return
          }
          if (!next) {
            set({ busy: false, error: SERVER_ERROR })
            return
          }
          save(next)
          set({ account: next, busy: false })
        } catch {
          // Network trouble never signs anyone out.
          set({ busy: false, error: NETWORK_ERROR })
        }
      },
      signOut() {
        signOutCount++
        set({ ...signedOut(), error: null })
      },
      async deleteAccount() {
        const current = get().account
        if (deps.apiBase === '' || !current || get().busy) return
        set({ busy: true, error: null })
        try {
          const { url, init } = buildRequest(deps.apiBase, '/me', { method: 'DELETE', token: current.token })
          const res = await deps.fetch(url, init)
          if (get().account?.token !== current.token) {
            set({ busy: false })
            return
          }
          if (res.ok || res.status === 401) {
            set({ ...signedOut(), busy: false })
            return
          }
          set({ busy: false, error: "The account wasn't deleted. Try again in a minute." })
        } catch {
          set({ busy: false, error: NETWORK_ERROR })
        }
      },
    }
  })
}

export const useAccount = createAccountStore({
  apiBase: API_BASE,
  fetch: (...args) => globalThis.fetch(...args),
  storage: browserStorage(),
})

/** Authorization header for the signed-in account; {} when signed out. */
export function authHeaders(): Record<string, string> {
  const a = useAccount.getState().account
  return a ? { Authorization: `Bearer ${a.token}` } : {}
}
