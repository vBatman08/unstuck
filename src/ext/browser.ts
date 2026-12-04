// The only file that touches the `chrome` global. Promise-based MV3 calls, with a localStorage-backed
// stand-in so the extension pages can be tried in an ordinary tab (`npm run dev:ext`).
// Imported only from code guarded by IS_EXTENSION (or lazily), never eagerly from website code.
import { IS_EXTENSION } from './env'

export interface ExtApi {
  requestOrigin(origin: string): Promise<boolean>
  hasOrigin(origin: string): Promise<boolean>
  removeOrigin(origin: string): Promise<void>
  requestNotifications(): Promise<boolean>
  storageGet(key: string): Promise<unknown>
  storageSet(key: string, value: unknown): Promise<void>
  storageRemove(key: string): Promise<void>
  onStorageChanged(cb: (key: string, newValue: unknown) => void): () => void
  openTab(url: string): void
  pageUrl(path: string): string
}

/** The permission match pattern for an origin (`https://host[:port]`, no path). */
export function originPattern(origin: string): string {
  return origin.replace(/\/+$/, '') + '/*'
}

// ---- The slice of the chrome.* API this file uses (no @types/chrome) ----

interface Permissions {
  request(p: { origins?: string[]; permissions?: string[] }): Promise<boolean>
  contains(p: { origins?: string[]; permissions?: string[] }): Promise<boolean>
  remove(p: { origins?: string[]; permissions?: string[] }): Promise<boolean>
}
interface StorageChange {
  newValue?: unknown
}
interface ChromeLike {
  runtime: { id?: string; getURL(path: string): string }
  permissions: Permissions
  storage: {
    local: {
      get(key: string): Promise<Record<string, unknown>>
      set(items: Record<string, unknown>): Promise<void>
      remove(key: string): Promise<void>
    }
    onChanged: {
      addListener(cb: (changes: Record<string, StorageChange>, area: string) => void): void
      removeListener(cb: (changes: Record<string, StorageChange>, area: string) => void): void
    }
  }
  tabs: { create(p: { url: string }): Promise<unknown> | void }
}

/** The real API over a chrome object. */
export function createChromeApi(c: ChromeLike): ExtApi {
  return {
    requestOrigin: (origin) => c.permissions.request({ origins: [originPattern(origin)] }),
    hasOrigin: (origin) => c.permissions.contains({ origins: [originPattern(origin)] }),
    removeOrigin: async (origin) => {
      await c.permissions.remove({ origins: [originPattern(origin)] })
    },
    requestNotifications: () => c.permissions.request({ permissions: ['notifications'] }),
    storageGet: async (key) => (await c.storage.local.get(key))[key],
    storageSet: (key, value) => c.storage.local.set({ [key]: value }),
    storageRemove: (key) => c.storage.local.remove(key),
    onStorageChanged: (cb) => {
      const listener = (changes: Record<string, StorageChange>, area: string) => {
        if (area !== 'local') return
        for (const key of Object.keys(changes)) cb(key, changes[key]?.newValue)
      }
      c.storage.onChanged.addListener(listener)
      return () => c.storage.onChanged.removeListener(listener)
    },
    openTab: (url) => {
      void c.tabs.create({ url })
    },
    pageUrl: (path) => c.runtime.getURL(path),
  }
}

// ---- Stand-in for `npm run dev:ext` ----

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}
/** What the browser's `storage` event gives us: the key, and the new raw string (null when removed). */
export interface DevEnv {
  storage: StorageLike
  /** Subscribe to changes made by other tabs. Returns an unsubscribe function. */
  listenOtherTabs(cb: (key: string | null, newValue: string | null) => void): () => void
  open(url: string): void
  /** Base used by pageUrl, e.g. the current origin + '/'. */
  baseUrl: string
}

const DEV_PREFIX = 'extdev:'

function parse(raw: string | null): unknown {
  if (raw === null) return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

/** Grants every request. Data lives under localStorage keys `extdev:<key>`. */
export function createDevApi(env: DevEnv): ExtApi {
  const listeners = new Set<(key: string, newValue: unknown) => void>()
  const emit = (key: string, v: unknown) => listeners.forEach((l) => l(key, v))
  const granted = new Set<string>()
  let unlisten: (() => void) | undefined
  const ensureListening = () => {
    if (unlisten) return
    unlisten = env.listenOtherTabs((k, raw) => {
      if (k !== null && k.startsWith(DEV_PREFIX)) emit(k.slice(DEV_PREFIX.length), parse(raw))
    })
  }
  return {
    requestOrigin: async (origin) => {
      granted.add(origin)
      return true
    },
    hasOrigin: async (origin) => granted.has(origin),
    removeOrigin: async (origin) => {
      granted.delete(origin)
    },
    requestNotifications: async () => true,
    storageGet: async (key) => parse(env.storage.getItem(DEV_PREFIX + key)),
    storageSet: async (key, value) => {
      env.storage.setItem(DEV_PREFIX + key, JSON.stringify(value))
      emit(key, value)
    },
    storageRemove: async (key) => {
      env.storage.removeItem(DEV_PREFIX + key)
      emit(key, undefined)
    },
    onStorageChanged: (cb) => {
      ensureListening()
      listeners.add(cb)
      return () => {
        listeners.delete(cb)
        if (listeners.size === 0 && unlisten) {
          unlisten()
          unlisten = undefined
        }
      }
    },
    openTab: (url) => env.open(url),
    pageUrl: (path) => new URL(path, env.baseUrl).href,
  }
}

/** Pure choice of API; `extApi()` feeds it the real globals. */
export function selectApi(opts: {
  chrome: ChromeLike | undefined
  isExtension: boolean
  isDev: boolean
  makeDev: () => ExtApi
}): ExtApi | null {
  if (opts.chrome?.runtime?.id) return createChromeApi(opts.chrome)
  if (opts.isExtension && opts.isDev) return opts.makeDev()
  return null
}

let cached: ExtApi | null | undefined

function browserDevApi(): ExtApi {
  return createDevApi({
    storage: localStorage,
    listenOtherTabs: (cb) => {
      const h = (e: StorageEvent) => cb(e.key, e.newValue)
      window.addEventListener('storage', h)
      return () => window.removeEventListener('storage', h)
    },
    open: (url) => void window.open(url, '_blank', 'noopener'),
    baseUrl: window.location.origin + '/',
  })
}

/**
 * Real API inside the extension; in `npm run dev:ext` (no chrome.runtime.id) a stand-in backed by
 * localStorage keys `extdev:<key>` that grants every request; null on the website.
 */
export function extApi(): ExtApi | null {
  if (cached !== undefined) return cached
  cached = selectApi({
    chrome: (globalThis as { chrome?: ChromeLike }).chrome,
    isExtension: IS_EXTENSION,
    isDev: import.meta.env.DEV,
    makeDev: browserDevApi,
  })
  return cached
}
