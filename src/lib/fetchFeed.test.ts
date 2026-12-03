import { afterEach, describe, expect, it, vi } from 'vitest'

async function load(relay: string) {
  vi.resetModules()
  vi.doMock('../config', () => ({ RELAY_URL: relay }))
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
})
