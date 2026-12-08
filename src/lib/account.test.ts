import { describe, expect, it, vi } from 'vitest'
import { ACCOUNT_KEY, buildRequest, createAccountStore, isSupporter, parseAccount, parseStoredSession } from './account'
import type { Account, KeyValueStorage } from './account'

const acct: Account = { token: 'tok', email: 'a@b.co', supporterUntil: '2027-12-03', code: 'UNSTUCK-7K3M9QXD' }

function fakeStorage(initial: Record<string, string> = {}): KeyValueStorage & { data: Record<string, string> } {
  const data = { ...initial }
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => void (data[k] = v),
    removeItem: (k) => void delete data[k],
  }
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

describe('isSupporter', () => {
  it('needs an account with a date that is not past', () => {
    expect(isSupporter(null, '2026-12-03')).toBe(false)
    expect(isSupporter({ ...acct, supporterUntil: null }, '2026-12-03')).toBe(false)
    expect(isSupporter({ ...acct, supporterUntil: '2026-12-02' }, '2026-12-03')).toBe(false)
    expect(isSupporter({ ...acct, supporterUntil: '2026-12-03' }, '2026-12-03')).toBe(true)
    expect(isSupporter(acct, '2026-12-03')).toBe(true)
  })
})

describe('parsing', () => {
  it('accepts a good session and rejects bad ones', () => {
    expect(parseStoredSession(JSON.stringify(acct))).toEqual(acct)
    expect(parseStoredSession(null)).toBeNull()
    expect(parseStoredSession('nope')).toBeNull()
    expect(parseStoredSession(JSON.stringify({ ...acct, token: '' }))).toBeNull()
    expect(parseStoredSession(JSON.stringify({ ...acct, supporterUntil: 'soon' }))).toBeNull()
    expect(parseStoredSession(JSON.stringify({ email: 'x' }))).toBeNull()
  })
  it('keeps owner only when it is true; older saved accounts without it still load', () => {
    expect(parseStoredSession(JSON.stringify({ ...acct, owner: true }))).toEqual({ ...acct, owner: true })
    expect(parseStoredSession(JSON.stringify({ ...acct, owner: false }))).toEqual(acct)
    expect(parseStoredSession(JSON.stringify({ ...acct, owner: 'yes' }))).toEqual(acct)
    expect(parseAccount({ ...acct, owner: true })?.owner).toBe(true)
    expect(parseAccount(acct)).not.toHaveProperty('owner')
  })
  it('takes the token from the saved session when the server omits it', () => {
    expect(parseAccount({ email: 'a@b.co', supporterUntil: null, code: 'C' }, 'old')).toEqual({ token: 'old', email: 'a@b.co', supporterUntil: null, code: 'C' })
    expect(parseAccount({ email: 'a@b.co', supporterUntil: null, code: 'C' })).toBeNull()
  })
})

describe('buildRequest', () => {
  it('adds the bearer token and JSON body only when given', () => {
    const a = buildRequest('/api', '/me', { token: 't' })
    expect(a.url).toBe('/api/me')
    expect(a.init.headers).toEqual({ Authorization: 'Bearer t' })
    expect(a.init.body).toBeUndefined()
    const b = buildRequest('https://x.test/api', '/auth/google', { method: 'POST', body: { credential: 'c' } })
    expect(b.url).toBe('https://x.test/api/auth/google')
    expect(b.init.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(b.init.body).toBe('{"credential":"c"}')
    expect(b.init.credentials).toBe('omit')
  })
})

describe('account store', () => {
  it('starts from the saved session', () => {
    const store = createAccountStore({ apiBase: '/api', fetch: vi.fn(), storage: fakeStorage({ [ACCOUNT_KEY]: JSON.stringify(acct) }) })
    expect(store.getState().account).toEqual(acct)
  })
  it('ignores a saved session and sends nothing when there is no server', async () => {
    const f = vi.fn()
    const store = createAccountStore({ apiBase: '', fetch: f as unknown as typeof fetch, storage: fakeStorage({ [ACCOUNT_KEY]: JSON.stringify(acct) }) })
    expect(store.getState().account).toBeNull()
    await store.getState().signIn('x')
    await store.getState().refresh()
    await store.getState().deleteAccount()
    expect(f).not.toHaveBeenCalled()
  })
  it('signIn saves the session', async () => {
    const storage = fakeStorage()
    const f = vi.fn(async () => json(200, acct))
    const store = createAccountStore({ apiBase: '/api', fetch: f as unknown as typeof fetch, storage })
    await store.getState().signIn('cred')
    expect(store.getState().account).toEqual(acct)
    expect(JSON.parse(storage.data[ACCOUNT_KEY])).toEqual(acct)
    expect((f.mock.calls[0] as unknown[])[0]).toBe('/api/auth/google')
  })
  it('a refused sign-in sets a plain error and saves nothing', async () => {
    const storage = fakeStorage()
    const store = createAccountStore({ apiBase: '/api', fetch: (async () => json(401, { error: 'bad' })) as unknown as typeof fetch, storage })
    await store.getState().signIn('cred')
    expect(store.getState().account).toBeNull()
    expect(store.getState().error).toBeTruthy()
    expect(storage.data[ACCOUNT_KEY]).toBeUndefined()
  })
  it('refresh updates the date and keeps the token', async () => {
    const storage = fakeStorage({ [ACCOUNT_KEY]: JSON.stringify({ ...acct, supporterUntil: null }) })
    const store = createAccountStore({ apiBase: '/api', fetch: (async () => json(200, { email: acct.email, supporterUntil: '2027-12-03', code: acct.code })) as unknown as typeof fetch, storage })
    await store.getState().refresh()
    expect(store.getState().account).toEqual(acct)
  })
  it('a 401 on refresh signs out', async () => {
    const storage = fakeStorage({ [ACCOUNT_KEY]: JSON.stringify(acct) })
    const store = createAccountStore({ apiBase: '/api', fetch: (async () => json(401, { error: 'x' })) as unknown as typeof fetch, storage })
    await store.getState().refresh()
    expect(store.getState().account).toBeNull()
    expect(storage.data[ACCOUNT_KEY]).toBeUndefined()
  })
  it('a network error keeps the session and sets error', async () => {
    const storage = fakeStorage({ [ACCOUNT_KEY]: JSON.stringify(acct) })
    const store = createAccountStore({ apiBase: '/api', fetch: (async () => { throw new TypeError('offline') }) as unknown as typeof fetch, storage })
    await store.getState().refresh()
    expect(store.getState().account).toEqual(acct)
    expect(store.getState().error).toBeTruthy()
    expect(storage.data[ACCOUNT_KEY]).toBeTruthy()
  })
  it('deleteAccount sends DELETE then signs out; failure keeps the session', async () => {
    const storage = fakeStorage({ [ACCOUNT_KEY]: JSON.stringify(acct) })
    const f = vi.fn(async () => new Response(null, { status: 204 }))
    const store = createAccountStore({ apiBase: '/api', fetch: f as unknown as typeof fetch, storage })
    await store.getState().deleteAccount()
    expect((f.mock.calls[0] as unknown[])[1]).toMatchObject({ method: 'DELETE' })
    expect(store.getState().account).toBeNull()
    expect(storage.data[ACCOUNT_KEY]).toBeUndefined()

    const keep = createAccountStore({ apiBase: '/api', fetch: (async () => json(500, {})) as unknown as typeof fetch, storage: fakeStorage({ [ACCOUNT_KEY]: JSON.stringify(acct) }) })
    await keep.getState().deleteAccount()
    expect(keep.getState().account).toEqual(acct)
    expect(keep.getState().error).toBeTruthy()
  })
  it('signOut clears the session', () => {
    const storage = fakeStorage({ [ACCOUNT_KEY]: JSON.stringify(acct) })
    const store = createAccountStore({ apiBase: '/api', fetch: vi.fn(), storage })
    store.getState().signOut()
    expect(store.getState().account).toBeNull()
    expect(storage.data[ACCOUNT_KEY]).toBeUndefined()
  })
  it('a refresh that resolves after signOut does not bring the session back', async () => {
    const storage = fakeStorage({ [ACCOUNT_KEY]: JSON.stringify(acct) })
    let release!: (r: Response) => void
    const f = vi.fn(() => new Promise<Response>((r) => (release = r)))
    const store = createAccountStore({ apiBase: '/api', fetch: f as unknown as typeof fetch, storage })
    const pending = store.getState().refresh()
    store.getState().signOut()
    release(json(200, { email: acct.email, supporterUntil: '2027-12-03', code: acct.code }))
    await pending
    expect(store.getState().account).toBeNull()
    expect(store.getState().busy).toBe(false)
    expect(storage.data[ACCOUNT_KEY]).toBeUndefined()
  })
  it('a sign-in that resolves after signOut does not save a session', async () => {
    const storage = fakeStorage()
    let release!: (r: Response) => void
    const f = vi.fn(() => new Promise<Response>((r) => (release = r)))
    const store = createAccountStore({ apiBase: '/api', fetch: f as unknown as typeof fetch, storage })
    const pending = store.getState().signIn('cred')
    store.getState().signOut()
    release(json(200, acct))
    await pending
    expect(store.getState().account).toBeNull()
    expect(store.getState().busy).toBe(false)
    expect(storage.data[ACCOUNT_KEY]).toBeUndefined()
  })
  it('adopt keeps the handed-over session and checks it with the server', async () => {
    const storage = fakeStorage()
    const f = vi.fn(async () => json(200, { email: acct.email, supporterUntil: '2027-12-03', code: acct.code }))
    const store = createAccountStore({ apiBase: '/api', fetch: f as unknown as typeof fetch, storage })
    await store.getState().adopt({ ...acct, supporterUntil: null })
    expect(store.getState().account).toEqual(acct)
    expect(JSON.parse(storage.data[ACCOUNT_KEY])).toEqual(acct)
    expect((f.mock.calls[0] as unknown[])[0]).toBe('/api/me')
    expect(((f.mock.calls[0] as unknown[])[1] as RequestInit).headers).toEqual({ Authorization: 'Bearer tok' })
  })
  it('adopt of a session the server refuses signs out as usual', async () => {
    const storage = fakeStorage()
    const store = createAccountStore({ apiBase: '/api', fetch: (async () => json(401, { error: 'x' })) as unknown as typeof fetch, storage })
    await store.getState().adopt(acct)
    expect(store.getState().account).toBeNull()
    expect(storage.data[ACCOUNT_KEY]).toBeUndefined()
  })
  it('adopt does nothing when there is no server', async () => {
    const f = vi.fn()
    const storage = fakeStorage()
    const store = createAccountStore({ apiBase: '', fetch: f as unknown as typeof fetch, storage })
    await store.getState().adopt(acct)
    expect(store.getState().account).toBeNull()
    expect(storage.data[ACCOUNT_KEY]).toBeUndefined()
    expect(f).not.toHaveBeenCalled()
  })
  it('adopt keeps a network error from signing anyone out', async () => {
    const store = createAccountStore({ apiBase: '/api', fetch: (async () => { throw new TypeError('offline') }) as unknown as typeof fetch, storage: fakeStorage() })
    await store.getState().adopt(acct)
    expect(store.getState().account).toEqual(acct)
  })
  it('a sign-in still in flight cannot undo an adopted session', async () => {
    const storage = fakeStorage()
    let release!: (r: Response) => void
    const calls: string[] = []
    const f = vi.fn((url: string) => {
      calls.push(url)
      if (url.endsWith('/me')) return Promise.resolve(json(200, { email: acct.email, supporterUntil: null, code: acct.code }))
      return new Promise<Response>((r) => (release = r))
    })
    const store = createAccountStore({ apiBase: '/api', fetch: f as unknown as typeof fetch, storage })
    const pending = store.getState().signIn('cred')
    await store.getState().adopt(acct)
    release(json(200, { ...acct, token: 'other', email: 'other@b.co' }))
    await pending
    expect(store.getState().account?.token).toBe('tok')
    expect(JSON.parse(storage.data[ACCOUNT_KEY]).token).toBe('tok')
  })
  it('a refresh still in flight for the old account cannot undo an adopted one', async () => {
    const storage = fakeStorage({ [ACCOUNT_KEY]: JSON.stringify({ ...acct, token: 'old', email: 'old@b.co' }) })
    let release!: (r: Response) => void
    const f = vi.fn((_url: string, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization
      if (auth === 'Bearer old') return new Promise<Response>((r) => (release = r))
      return Promise.resolve(json(200, { email: acct.email, supporterUntil: null, code: acct.code }))
    })
    const store = createAccountStore({ apiBase: '/api', fetch: f as unknown as typeof fetch, storage })
    const oldRefresh = store.getState().refresh()
    await store.getState().adopt(acct)
    release(json(401, { error: 'x' }))
    await oldRefresh
    expect(store.getState().account?.token).toBe('tok')
    expect(JSON.parse(storage.data[ACCOUNT_KEY]).token).toBe('tok')
  })
  it('a delete still in flight for the old account cannot sign out an adopted one', async () => {
    const storage = fakeStorage({ [ACCOUNT_KEY]: JSON.stringify({ ...acct, token: 'old', email: 'old@b.co' }) })
    let release!: (r: Response) => void
    const f = vi.fn((_url: string, init?: RequestInit) =>
      init?.method === 'DELETE'
        ? new Promise<Response>((r) => (release = r))
        : Promise.resolve(json(200, { email: acct.email, supporterUntil: null, code: acct.code })),
    )
    const store = createAccountStore({ apiBase: '/api', fetch: f as unknown as typeof fetch, storage })
    const pending = store.getState().deleteAccount()
    await store.getState().adopt(acct).catch(() => undefined)
    release(json(200, {}))
    await pending
    expect(store.getState().busy).toBe(false)
    expect(store.getState().account?.token).toBe('tok')
  })
})
