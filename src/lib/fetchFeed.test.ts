import { afterEach, describe, expect, it, vi } from 'vitest'

async function load(relay: string, apiBase = '') {
  vi.resetModules()
  vi.doMock('../config', () => ({ RELAY_URL: relay, API_BASE: apiBase, GOOGLE_CLIENT_ID: '', SUPPORT_URL: '' }))
  return import('./fetchFeed')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.doUnmock('../config')
})

describe('fetchFeed without a relay', () => {
  it('reports the relay as unavailable and never calls fetch', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { fetchFeed, relayAvailable } = await load('')
    expect(relayAvailable()).toBe(false)
    await expect(fetchFeed('https://example.com/feed.ics')).rejects.toThrow(/upload that file instead/)
    expect(fetchFeed).toBeTypeOf('function')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('fetchFeed with a relay', () => {
  it('posts the link to the relay and returns the calendar text', async () => {
    const fetchMock = vi.fn(async () => new Response('BEGIN:VCALENDAR\nEND:VCALENDAR', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchFeed, relayAvailable } = await load('/api/ics')
    expect(relayAvailable()).toBe(true)
    const text = await fetchFeed('webcal://example.com/feed.ics')
    expect(text).toContain('BEGIN:VCALENDAR')
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/api/ics')
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({ url: 'https://example.com/feed.ics' })
  })

  it('uses a custom relay address', async () => {
    const fetchMock = vi.fn(async () => new Response('BEGIN:VCALENDAR', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchFeed } = await load('https://relay.example/ics')
    await fetchFeed('https://example.com/a.ics')
    expect((fetchMock.mock.calls[0] as unknown[])[0]).toBe('https://relay.example/ics')
  })

  it('rejects a relay answer that is not a calendar', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>', { status: 200 })))
    const { fetchFeed } = await load('/api/ics')
    await expect(fetchFeed('https://example.com/a.ics')).rejects.toThrow(/calendar file/)
  })

  it('sends no Authorization header when signed out', async () => {
    const fetchMock = vi.fn(async () => new Response('BEGIN:VCALENDAR', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchFeed } = await load('/api/ics')
    await fetchFeed('https://example.com/a.ics')
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]
    expect(init.headers).not.toHaveProperty('Authorization')
    expect(init.credentials).toBe('omit')
  })

  it('sends the account token as a Bearer header when signed in', async () => {
    const fetchMock = vi.fn(async () => new Response('BEGIN:VCALENDAR', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchFeed } = await load('/api/ics', '/api')
    const { useAccount } = await import('./account')
    useAccount.setState({ account: { token: 'tok123', email: 'a@b.c', supporterUntil: '2099-01-01', code: 'UNSTUCK-AAAAAAAA' } })
    await fetchFeed('https://example.com/a.ics')
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok123')
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json')
  })

  it('does not send the token to a relay on another host', async () => {
    const fetchMock = vi.fn(async () => new Response('BEGIN:VCALENDAR', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchFeed } = await load('https://relay.example/ics', '/api')
    const { useAccount } = await import('./account')
    useAccount.setState({ account: { token: 'tok123', email: 'a@b.c', supporterUntil: '2099-01-01', code: 'UNSTUCK-AAAAAAAA' } })
    await fetchFeed('https://example.com/a.ics')
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]
    expect(init.headers).not.toHaveProperty('Authorization')
  })

  it('throws a FeedLimitError carrying the limit on 429', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'limit', limit: 100 }), { status: 429 })))
    const { fetchFeed, FeedLimitError } = await load('/api/ics')
    const err = await fetchFeed('https://example.com/a.ics').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(FeedLimitError)
    expect((err as InstanceType<typeof FeedLimitError>).limit).toBe(100)
  })

  it('carries the scope from the 429 body', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'limit', limit: 3, scope: 'network' }), { status: 429 })))
    const { fetchFeed, FeedLimitError } = await load('/api/ics')
    const err = await fetchFeed('https://example.com/a.ics').catch((e: unknown) => e)
    expect((err as InstanceType<typeof FeedLimitError>).scope).toBe('network')
    expect((err as Error).message).toMatch(/This network/)
  })

  it('a failed-scope 429 shows the failed-tries line and is not a daily-check limit', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'limit', scope: 'failed' }), { status: 429 })))
    const { fetchFeed, FeedLimitError } = await load('/api/ics')
    const err = await fetchFeed('https://example.com/a.ics').catch((e: unknown) => e)
    expect(err).not.toBeInstanceOf(FeedLimitError)
    expect((err as Error).message).toBe("Too many calendar links didn't work today. Try again tomorrow, or upload the file.")
    expect((err as Error).message).not.toMatch(/free check/)
  })

  it('falls back to the free limit when the 429 body is unreadable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 429 })))
    const { fetchFeed, FeedLimitError } = await load('/api/ics')
    const err = await fetchFeed('https://example.com/a.ics').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(FeedLimitError)
    expect((err as InstanceType<typeof FeedLimitError>).limit).toBe(3)
  })
})

describe('fetchFeed clean-up, retry and messages', () => {
  const reply = (status: number, reason?: string) => new Response(JSON.stringify({ error: 'x', ...(reason ? { reason } : {}) }), { status })
  it('trims spaces, quotes and angle brackets around a pasted link', async () => {
    const fetchMock = vi.fn(async () => new Response('BEGIN:VCALENDAR', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchFeed } = await load('/api/ics')
    for (const raw of ['  <https://example.com/a.ics>  ', '"https://example.com/a.ics"', '\u201chttps://example.com/a.ics\u201d ', ' webcal://example.com/a.ics\n'])
      await fetchFeed(raw)
    for (const c of fetchMock.mock.calls as unknown as Array<[string, RequestInit]>) expect(JSON.parse(c[1].body as string)).toEqual({ url: 'https://example.com/a.ics' })
  })
  it('retries once after a timeout, then succeeds', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(502, 'timeout')).mockResolvedValueOnce(new Response('BEGIN:VCALENDAR', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchFeed } = await load('/api/ics')
    await expect(fetchFeed('https://example.com/a.ics')).resolves.toContain('BEGIN:VCALENDAR')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  it('retries once after an upstream failure, then gives up', async () => {
    const fetchMock = vi.fn(async () => reply(502, 'upstream'))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchFeed } = await load('/api/ics')
    await expect(fetchFeed('https://example.com/a.ics')).rejects.toThrow(/didn't respond/)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  it.each([
    ['badredirect', /didn't respond/],
    ['badrequest', /refused that link/],
  ] as const)('does not retry %s', async (reason, message) => {
    const fetchMock = vi.fn(async () => reply(502, reason))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchFeed } = await load('/api/ics')
    await expect(fetchFeed('https://example.com/a.ics')).rejects.toThrow(message)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('does not retry when retry is false', async () => {
    const fetchMock = vi.fn(async () => reply(502, 'timeout'))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchFeed } = await load('/api/ics')
    await expect(fetchFeed('https://example.com/a.ics', { retry: false })).rejects.toThrow(/took too long/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('says Canvas took too long after a second timeout', async () => {
    const fetchMock = vi.fn(async () => reply(502, 'timeout'))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchFeed } = await load('/api/ics')
    await expect(fetchFeed('https://example.com/a.ics')).rejects.toThrow(/^Canvas took too long to answer\. Try again in a minute\. You can also download/)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  it.each(['refused', 'notfound'])('does not retry %s and says the link may have been reset', async (reason) => {
    const fetchMock = vi.fn(async () => reply(502, reason))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchFeed } = await load('/api/ics')
    await expect(fetchFeed('https://example.com/a.ics')).rejects.toThrow(/^Canvas refused that link\. It may have been reset\. Copy the calendar feed link again\. You can also download/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('keeps the wording for a page address (422) and a big file (413), without retrying', async () => {
    const fetchMock = vi.fn(async () => reply(422, 'notcalendar'))
    vi.stubGlobal('fetch', fetchMock)
    const { fetchFeed } = await load('/api/ics')
    await expect(fetchFeed('https://example.com/a.ics')).rejects.toThrow(/not the page address/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fetchMock.mockImplementation(async () => reply(413, 'toolarge'))
    await expect(fetchFeed('https://example.com/a.ics')).rejects.toThrow(/too big/)
  })
})

describe('device id', () => {
  const fake = () => {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m }
  }
  it('is made once, stored and reused', async () => {
    const { deviceId, DEVICE_KEY } = await load('/api/ics')
    const st = fake()
    let n = 0
    const make = () => `made-id-${++n}`
    expect(deviceId(st, make)).toBe('made-id-1')
    expect(deviceId(st, make)).toBe('made-id-1')
    expect(st.m.get(DEVICE_KEY)).toBe('made-id-1')
  })
  it('is null when storage is unavailable or throws', async () => {
    const { deviceId } = await load('/api/ics')
    expect(deviceId(null, () => 'abcdefgh')).toBeNull()
    const bad = { getItem: () => { throw new Error('x') }, setItem: () => {}, removeItem: () => {} }
    expect(deviceId(bad, () => 'abcdefgh')).toBeNull()
  })
  it('is sent as X-Unstuck-Device on relay requests', async () => {
    const fetchMock = vi.fn(async () => new Response('BEGIN:VCALENDAR\nEND:VCALENDAR', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
    const { fetchFeed, relayIsOwnServer } = await load('/api/ics', '/api')
    expect(relayIsOwnServer()).toBe(true)
    await fetchFeed('https://example.com/a.ics')
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]
    const h = init.headers as Record<string, string>
    expect(h['X-Unstuck-Device']).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
  })
  it('is not made, stored or sent, and no sign-in goes, to a relay on another host', async () => {
    const fetchMock = vi.fn(async () => new Response('BEGIN:VCALENDAR\nEND:VCALENDAR', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const store = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
    const { fetchFeed, relayIsOwnServer } = await load('https://other.example/ics', '/api')
    expect(relayIsOwnServer()).toBe(false)
    await fetchFeed('https://example.com/a.ics')
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]
    const h = init.headers as Record<string, string>
    expect(h).not.toHaveProperty('Authorization')
    expect(h).not.toHaveProperty('X-Unstuck-Device')
    expect(store.has('unstuck:device')).toBe(false)
  })
})
