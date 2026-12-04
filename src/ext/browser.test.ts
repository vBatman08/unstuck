import { describe, expect, it } from 'vitest'
import { createChromeApi, createDevApi, originPattern, selectApi } from './browser'
import type { DevEnv, StorageLike } from './browser'

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  }
}

function devEnv() {
  const storage = memoryStorage()
  const opened: string[] = []
  let other: ((k: string | null, v: string | null) => void) | undefined
  const env: DevEnv = {
    storage,
    listenOtherTabs: (cb) => {
      other = cb
      return () => {
        other = undefined
      }
    },
    open: (u) => void opened.push(u),
    baseUrl: 'http://localhost:5175/',
  }
  return { env, storage, opened, fire: (k: string | null, v: string | null) => other?.(k, v), listening: () => other !== undefined }
}

describe('originPattern', () => {
  it('adds /* to an origin', () => {
    expect(originPattern('https://school.instructure.com')).toBe('https://school.instructure.com/*')
    expect(originPattern('https://a.edu:8443/')).toBe('https://a.edu:8443/*')
  })
})

describe('dev stand-in', () => {
  it('round-trips values under extdev: keys', async () => {
    const t = devEnv()
    const api = createDevApi(t.env)
    await api.storageSet('k', { a: 1 })
    expect(t.storage.data.get('extdev:k')).toBe('{"a":1}')
    expect(await api.storageGet('k')).toEqual({ a: 1 })
    await api.storageRemove('k')
    expect(await api.storageGet('k')).toBeUndefined()
  })

  it('ignores unreadable stored values', async () => {
    const t = devEnv()
    t.storage.data.set('extdev:bad', '{nope')
    expect(await createDevApi(t.env).storageGet('bad')).toBeUndefined()
  })

  it('grants permissions and remembers origins', async () => {
    const api = createDevApi(devEnv().env)
    expect(await api.hasOrigin('https://x.edu')).toBe(false)
    expect(await api.requestOrigin('https://x.edu')).toBe(true)
    expect(await api.hasOrigin('https://x.edu')).toBe(true)
    await api.removeOrigin('https://x.edu')
    expect(await api.hasOrigin('https://x.edu')).toBe(false)
    expect(await api.requestNotifications()).toBe(true)
  })

  it('tells listeners about own writes and other tabs, and stops after unsubscribe', async () => {
    const t = devEnv()
    const api = createDevApi(t.env)
    const seen: [string, unknown][] = []
    const off = api.onStorageChanged((k, v) => seen.push([k, v]))
    expect(t.listening()).toBe(true)
    await api.storageSet('a', 1)
    t.fire('extdev:b', '2')
    t.fire('unrelated', '3')
    t.fire(null, null)
    await api.storageRemove('a')
    expect(seen).toEqual([['a', 1], ['b', 2], ['a', undefined]])
    off()
    expect(t.listening()).toBe(false)
    await api.storageSet('a', 5)
    expect(seen).toHaveLength(3)
  })

  it('opens tabs and builds page urls', () => {
    const t = devEnv()
    const api = createDevApi(t.env)
    api.openTab('https://example.com/')
    expect(t.opened).toEqual(['https://example.com/'])
    expect(api.pageUrl('newtab.html#/setup')).toBe('http://localhost:5175/newtab.html#/setup')
  })
})

describe('chrome adapter', () => {
  function fakeChrome() {
    const calls: string[] = []
    const store: Record<string, unknown> = {}
    let listener: ((c: Record<string, { newValue?: unknown }>, area: string) => void) | undefined
    const chrome = {
      runtime: { id: 'abc', getURL: (p: string) => `chrome-extension://abc/${p}` },
      permissions: {
        request: async (p: unknown) => (calls.push('request ' + JSON.stringify(p)), true),
        contains: async (p: unknown) => (calls.push('contains ' + JSON.stringify(p)), false),
        remove: async (p: unknown) => (calls.push('remove ' + JSON.stringify(p)), true),
      },
      storage: {
        local: {
          get: async (k: string) => (k in store ? { [k]: store[k] } : {}),
          set: async (items: Record<string, unknown>) => void Object.assign(store, items),
          remove: async (k: string) => void delete store[k],
        },
        onChanged: {
          addListener: (cb: typeof listener) => void (listener = cb),
          removeListener: () => void (listener = undefined),
        },
      },
      tabs: { create: (p: { url: string }) => void calls.push('tab ' + p.url) },
    }
    return { chrome, calls, fire: (c: Record<string, { newValue?: unknown }>, area: string) => listener?.(c, area) }
  }

  it('maps permissions to match patterns', async () => {
    const f = fakeChrome()
    const api = createChromeApi(f.chrome)
    expect(await api.requestOrigin('https://x.edu')).toBe(true)
    expect(await api.hasOrigin('https://x.edu')).toBe(false)
    await api.removeOrigin('https://x.edu')
    await api.requestNotifications()
    expect(f.calls).toEqual([
      'request {"origins":["https://x.edu/*"]}',
      'contains {"origins":["https://x.edu/*"]}',
      'remove {"origins":["https://x.edu/*"]}',
      'request {"permissions":["notifications"]}',
    ])
  })

  it('reads, writes and removes storage', async () => {
    const api = createChromeApi(fakeChrome().chrome)
    expect(await api.storageGet('k')).toBeUndefined()
    await api.storageSet('k', 'v')
    expect(await api.storageGet('k')).toBe('v')
    await api.storageRemove('k')
    expect(await api.storageGet('k')).toBeUndefined()
  })

  it('only reports local-area changes', () => {
    const f = fakeChrome()
    const seen: [string, unknown][] = []
    const off = createChromeApi(f.chrome).onStorageChanged((k, v) => seen.push([k, v]))
    f.fire({ a: { newValue: 1 }, b: {} }, 'local')
    f.fire({ c: { newValue: 2 } }, 'sync')
    expect(seen).toEqual([['a', 1], ['b', undefined]])
    off()
    f.fire({ a: { newValue: 3 } }, 'local')
    expect(seen).toHaveLength(2)
  })

  it('opens tabs and resolves page urls', () => {
    const f = fakeChrome()
    const api = createChromeApi(f.chrome)
    api.openTab('https://a.b/')
    expect(f.calls).toContain('tab https://a.b/')
    expect(api.pageUrl('popup.html')).toBe('chrome-extension://abc/popup.html')
  })
})

describe('selectApi', () => {
  const dev = () => createDevApi(devEnv().env)
  it('prefers the real chrome api', () => {
    const api = selectApi({ chrome: { runtime: { id: 'x', getURL: (p: string) => p } } as never, isExtension: true, isDev: true, makeDev: dev })
    expect(api?.pageUrl('a')).toBe('a')
  })
  it('uses the stand-in only in extension dev builds', () => {
    expect(selectApi({ chrome: undefined, isExtension: true, isDev: true, makeDev: dev })).not.toBeNull()
    expect(selectApi({ chrome: undefined, isExtension: true, isDev: false, makeDev: dev })).toBeNull()
  })
  it('is null on the website', () => {
    expect(selectApi({ chrome: undefined, isExtension: false, isDev: true, makeDev: dev })).toBeNull()
    expect(selectApi({ chrome: { runtime: {} } as never, isExtension: false, isDev: false, makeDev: dev })).toBeNull()
  })
})
