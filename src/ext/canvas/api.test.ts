import { describe, expect, it } from 'vitest'
import { CanvasNetworkError, NotCanvasError, NotSignedInError, fetchPlannerItems, fetchSelf, nextLink } from './api'

const ORIGIN = 'https://school.instructure.com'
const json = (body: unknown, headers: Record<string, string> = {}, prefix = '') =>
  new Response(prefix + JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } })

describe('fetchSelf', () => {
  it('returns the first name and sends the login with the request', async () => {
    let init: RequestInit | undefined
    const me = await fetchSelf(ORIGIN, {
      fetch: async (_u, i) => {
        init = i
        return json({ id: 1, name: 'Sam Rivera', short_name: 'Sam R', first_name: 'Sam' }, {}, 'while(1);')
      },
    })
    expect(me).toEqual({ firstName: 'Sam' })
    expect(init?.credentials).toBe('include')
    expect(init?.redirect).toBe('manual')
    expect(new Headers(init?.headers).get('Accept')).toBe('application/json')
  })
  it('maps 401 and redirects to NotSignedInError', async () => {
    await expect(fetchSelf(ORIGIN, { fetch: async () => new Response('{}', { status: 401 }) })).rejects.toBeInstanceOf(NotSignedInError)
    const redirect = { type: 'opaqueredirect', status: 0 } as unknown as Response
    await expect(fetchSelf(ORIGIN, { fetch: async () => redirect })).rejects.toBeInstanceOf(NotSignedInError)
  })
  it('maps non-JSON and wrong shapes to NotCanvasError', async () => {
    await expect(fetchSelf(ORIGIN, { fetch: async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } }) })).rejects.toBeInstanceOf(NotCanvasError)
    await expect(fetchSelf(ORIGIN, { fetch: async () => json([1]) })).rejects.toBeInstanceOf(NotCanvasError)
    await expect(fetchSelf(ORIGIN, { fetch: async () => json({ hello: 1 }) })).rejects.toBeInstanceOf(NotCanvasError)
    await expect(fetchSelf(ORIGIN, { fetch: async () => new Response('{}', { status: 403, headers: { 'content-type': 'application/json' } }) })).rejects.toBeInstanceOf(NotCanvasError)
  })
  it('maps a failed or slow request to CanvasNetworkError', async () => {
    await expect(fetchSelf(ORIGIN, { fetch: async () => Promise.reject(new TypeError('x')) })).rejects.toBeInstanceOf(CanvasNetworkError)
    const slow = (_u: string, i?: RequestInit) => new Promise<Response>((_r, rej) => i?.signal?.addEventListener('abort', () => rej(new DOMException('a', 'AbortError'))))
    const err = await fetchSelf(ORIGIN, { fetch: slow, timeoutMs: 5 }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(CanvasNetworkError)
    expect((err as CanvasNetworkError).timedOut).toBe(true)
  })
})

describe('nextLink', () => {
  it('finds rel=next and ignores the others', () => {
    const h = `<${ORIGIN}/api/v1/planner/items?page=1>; rel="current", <${ORIGIN}/api/v1/planner/items?page=2>; rel="next", <${ORIGIN}/x?page=9>; rel="last"`
    expect(nextLink(h, ORIGIN)).toBe(`${ORIGIN}/api/v1/planner/items?page=2`)
    expect(nextLink(`<${ORIGIN}/a>; rel="prev"`, ORIGIN)).toBeNull()
    expect(nextLink(null, ORIGIN)).toBeNull()
  })
})

describe('fetchPlannerItems', () => {
  const now = new Date(2026, 11, 3, 15, 0)
  it('asks for incomplete items from the start of today and follows next links', async () => {
    const urls: string[] = []
    const items = await fetchPlannerItems(ORIGIN, {
      now,
      fetch: async (u) => {
        urls.push(u)
        return urls.length === 1 ? json([{ a: 1 }], { link: `<${ORIGIN}/api/v1/planner/items?page=2&opaque=zz>; rel="next"` }) : json([{ a: 2 }])
      },
    })
    expect(items).toEqual([{ a: 1 }, { a: 2 }])
    const q = new URL(urls[0]).searchParams
    expect(q.get('filter')).toBe('incomplete_items')
    expect(q.get('per_page')).toBe('100')
    expect(q.get('start_date')).toBe(new Date(2026, 11, 3).toISOString())
    expect(q.get('end_date')).toBe(new Date(2027, 3, 2).toISOString())
    expect(urls[1]).toBe(`${ORIGIN}/api/v1/planner/items?page=2&opaque=zz`)
  })
  it('refuses a next link on another origin', async () => {
    const f = async () => json([], { link: '<https://evil.example/api/v1/planner/items?page=2>; rel="next"' })
    await expect(fetchPlannerItems(ORIGIN, { now, fetch: f })).rejects.toBeInstanceOf(NotCanvasError)
  })
  it('stops after 10 pages', async () => {
    let calls = 0
    const f = async () => {
      calls++
      return json([{}], { link: `<${ORIGIN}/api/v1/planner/items?page=${calls + 1}>; rel="next"` })
    }
    expect(await fetchPlannerItems(ORIGIN, { now, fetch: f })).toHaveLength(10)
    expect(calls).toBe(10)
  })
  it('rejects a body that is not a list', async () => {
    await expect(fetchPlannerItems(ORIGIN, { now, fetch: async () => json({ a: 1 }) })).rejects.toBeInstanceOf(NotCanvasError)
  })
})
