import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createSessionFor } from './app.ts'
import { TIMEOUT_MS, USER_AGENT, fetchCalendar } from './ics.ts'
import { verifyGoogleIdToken } from './google.ts'
import { bump, dayOf, hashIp, purgeOld, normaliseIp } from './ratelimit.ts'
import { signToken, verifyToken } from './token.ts'
import { CLIENT_ID, NOW, kofiBody, makeKey, post, setup } from './testutil.ts'

const sec = Math.floor(NOW / 1000)
const goodClaims = { iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: 'g1', email: 'Kid@Example.com', email_verified: true, exp: sec + 3600 }

describe('session token', () => {
  it('round-trips, rejects tampering, wrong secret and expiry', async () => {
    const t = await signToken('s', 'u1', NOW)
    expect(await verifyToken('s', t, NOW)).toEqual({ sub: 'u1' })
    expect(await verifyToken('other', t, NOW)).toBeNull()
    const [body, sig] = t.split('.')
    const forged = btoa(JSON.stringify({ sub: 'u2', exp: sec + 99999 })).replace(/=+$/, '')
    expect(await verifyToken('s', `${forged}.${sig}`, NOW)).toBeNull()
    expect(await verifyToken('s', `${body}.${sig!.slice(0, -2)}AA`, NOW)).toBeNull()
    expect(await verifyToken('s', 'garbage', NOW)).toBeNull()
    expect(await verifyToken('s', t, NOW + 179 * 86400_000)).toEqual({ sub: 'u1' })
    expect(await verifyToken('s', t, NOW + 181 * 86400_000)).toBeNull()
  })
})

describe('google id token', () => {
  const run = async (claims: Record<string, unknown>, mutate?: (t: string) => string, header?: Record<string, unknown>) => {
    const k = await makeKey()
    let tok = await k.sign(claims, header)
    if (mutate) tok = mutate(tok)
    return verifyGoogleIdToken(tok, CLIENT_ID, { now: () => NOW, fetchKeys: async () => k.keys })
  }
  it('accepts a good token and lower-cases the email', async () => {
    expect(await run(goodClaims)).toEqual({ sub: 'g1', email: 'kid@example.com' })
    expect(await run({ ...goodClaims, iss: 'accounts.google.com' })).not.toBeNull()
  })
  it('rejects wrong aud, wrong iss, expired, unverified email, bad signature, wrong alg', async () => {
    expect(await run({ ...goodClaims, aud: 'other' })).toBeNull()
    expect(await run({ ...goodClaims, iss: 'https://evil.example' })).toBeNull()
    expect(await run({ ...goodClaims, exp: sec - 1 })).toBeNull()
    expect(await run({ ...goodClaims, email_verified: false })).toBeNull()
    expect(await run(goodClaims, (t) => t.slice(0, -4) + 'AAAA')).toBeNull()
    expect(await run(goodClaims, undefined, { alg: 'none', kid: 'k1' })).toBeNull()
    expect(await run(goodClaims, undefined, { alg: 'RS256', kid: 'unknown' })).toBeNull()
    expect(await run(goodClaims, undefined, { alg: 'HS256', kid: 'k1' })).toBeNull()
  })
  it('rejects a token signed by a different key', async () => {
    const a = await makeKey()
    const b = await makeKey()
    const tok = await a.sign(goodClaims)
    expect(await verifyGoogleIdToken(tok, CLIENT_ID, { now: () => NOW, fetchKeys: async () => b.keys })).toBeNull()
  })
})

describe('sign-in, /api/me and delete', () => {
  it('POST /api/auth/google creates an account; /api/me and DELETE work', async () => {
    const t = setup()
    const k = await makeKey()
    const cred = await k.sign(goodClaims)
    const r = await t.call('/api/auth/google', post({ credential: cred }), { fetchKeys: async () => k.keys })
    expect(r.status).toBe(200)
    expect(r.headers.get('Cache-Control')).toBe('no-store')
    const s = (await r.json()) as { token: string; email: string; supporterUntil: string | null; code: string }
    expect(s.email).toBe('kid@example.com')
    expect(s.supporterUntil).toBeNull()
    expect(s.code).toMatch(/^UNSTUCK-[A-HJ-NP-Z2-9]{8}$/)
    const auth = { Authorization: `Bearer ${s.token}` }
    const me = await t.call('/api/me', { headers: auth })
    expect(await me.json()).toEqual({ email: 'kid@example.com', supporterUntil: null, code: s.code })
    expect((await t.call('/api/me')).status).toBe(401)
    expect((await t.call('/api/me', { headers: { Authorization: 'Bearer nope' } })).status).toBe(401)
    expect((await t.call('/api/me', { method: 'DELETE', headers: auth })).status).toBe(204)
    expect((await t.call('/api/me', { headers: auth })).status).toBe(401)
  })
  it('bad credential gives 401', async () => {
    const t = setup()
    const k = await makeKey()
    const r = await t.call('/api/auth/google', post({ credential: 'a.b.c' }), { fetchKeys: async () => k.keys })
    expect(r.status).toBe(401)
  })
  it('delete removes donations and counters too', async () => {
    const t = setup()
    const s = await createSessionFor(t.env, t.store, t.full, { sub: 'g1', email: 'a@b.com' })
    await t.call('/api/kofi', kofiBody({}))
    await t.call('/api/me', { method: 'DELETE', headers: { Authorization: `Bearer ${s.token}` } })
    expect(await t.store.lastDonation('a@b.com')).toBeNull()
  })
  it('answers 503 on account routes without a store or secret, but ics still validates', async () => {
    const { handle } = await import('./app.ts')
    const r = await handle(new Request('https://x.test/api/me'), { SESSION_SECRET: 's' }, null)
    expect(r.status).toBe(503)
    const r2 = await handle(new Request('https://x.test/api/ics', post({ url: 'http://nope' })), {}, null)
    expect(r2.status).toBe(400)
  })
})

describe('ko-fi', () => {
  const session = (t: ReturnType<typeof setup>, email = 'a@b.com') =>
    createSessionFor(t.env, t.store, t.full, { sub: 'g-' + email, email })
  const me = async (t: ReturnType<typeof setup>, token: string) =>
    (await (await t.call('/api/me', { headers: { Authorization: `Bearer ${token}` } })).json()) as { supporterUntil: string | null }

  it('wrong token is 401 and nothing is credited', async () => {
    const t = setup()
    expect((await t.call('/api/kofi', kofiBody({ verification_token: 'bad' }))).status).toBe(401)
    expect(await t.store.lastDonation('a@b.com')).toBeNull()
    expect((await t.call('/api/kofi', { method: 'POST', body: 'junk' })).status).toBe(401)
  })
  it('credits by email for 365 days; repeats are a no-op; later donation extends', async () => {
    const t = setup()
    const s = await session(t)
    expect((await t.call('/api/kofi', kofiBody({ email: 'A@B.com' }))).status).toBe(200)
    expect((await me(t, s.token)).supporterUntil).toBe('2027-06-10')
    expect((await t.call('/api/kofi', kofiBody({ timestamp: '2026-06-01T00:00:00Z' }))).status).toBe(200)
    expect((await me(t, s.token)).supporterUntil).toBe('2027-06-10')
    t.clock.now = Date.UTC(2026, 8, 1)
    await t.call('/api/kofi', kofiBody({ kofi_transaction_id: 't2', timestamp: '2026-09-01T00:00:00Z' }))
    expect((await me(t, s.token)).supporterUntil).toBe('2027-09-01')
  })
  it('credits by code in the message (case-insensitive) to the account email', async () => {
    const t = setup()
    const s = await session(t, 'kid@x.com')
    await t.call('/api/kofi', kofiBody({ email: 'friend@y.com', message: `thanks ${s.code.toLowerCase()}!` }))
    expect((await me(t, s.token)).supporterUntil).toBe('2027-06-10')
    expect(await t.store.lastDonation('friend@y.com')).toBeNull()
  })
  it('a donation before the account exists is matched at sign-in', async () => {
    const t = setup()
    await t.call('/api/kofi', kofiBody({ email: 'late@z.com' }))
    const s = await session(t, 'late@z.com')
    expect(s.supporterUntil).toBe('2027-06-10')
  })
  it('an expired donation does not make an active supporter for ics limits', async () => {
    const t = setup()
    const s = await session(t)
    await t.call('/api/kofi', kofiBody({ timestamp: '2024-01-01T00:00:00Z' }))
    expect((await me(t, s.token)).supporterUntil).toBe('2024-12-31')
    const auth = { Authorization: `Bearer ${s.token}` }
    const feed = async () => new Response('BEGIN:VCALENDAR\nEND:VCALENDAR')
    const go = () => t.call('/api/ics', post({ url: 'https://canvas.example.edu/f.ics' }, { ...auth, 'CF-Connecting-IP': '1.2.3.4' }), { fetch: feed })
    for (let i = 0; i < 3; i++) expect((await go()).status).toBe(200)
    expect((await go()).status).toBe(429)
  })
  it('a repeated transaction id with another email or code credits nothing new', async () => {
    const t = setup()
    await t.call('/api/kofi', kofiBody({}))
    await t.call('/api/kofi', kofiBody({ email: 'other@x.com' }))
    expect(await t.store.lastDonation('other@x.com')).toBeNull()
    const s = await session(t, 'kid@x.com')
    await t.call('/api/kofi', kofiBody({ email: 'other@x.com', message: s.code }))
    expect(await t.store.lastDonation('kid@x.com')).toBeNull()
  })
  it('a changed Google email keeps supporter status and delete leaves no donation rows', async () => {
    const t = setup()
    await createSessionFor(t.env, t.store, t.full, { sub: 'g1', email: 'a@x.com' })
    await t.call('/api/kofi', kofiBody({ email: 'a@x.com' }))
    const s = await createSessionFor(t.env, t.store, t.full, { sub: 'g1', email: 'b@x.com' })
    expect(s.supporterUntil).toBe('2027-06-10')
    expect(await t.store.lastDonation('a@x.com')).toBeNull()
    expect((await me(t, s.token)).supporterUntil).toBe('2027-06-10')
    await t.call('/api/me', { method: 'DELETE', headers: { Authorization: `Bearer ${s.token}` } })
    expect(await t.store.lastDonation('b@x.com')).toBeNull()
    expect(await t.store.lastDonation('a@x.com')).toBeNull()
  })
})

describe('/api/ics', () => {
  const feed = (): typeof fetch => async () => new Response('BEGIN:VCALENDAR\nEND:VCALENDAR', { status: 200 })
  const ics = (t: ReturnType<typeof setup>, body: unknown, headers: Record<string, string> = {}) =>
    t.call('/api/ics', post(body, { 'CF-Connecting-IP': '1.2.3.4', ...headers }), { fetch: feed() })
  const good = { url: 'https://canvas.example.edu/feed.ics' }

  it('keeps validation rules', async () => {
    const t = setup()
    for (const url of ['http://a.edu/x.ics', 'https://localhost/x', 'https://127.0.0.1/x', 'https://u:p@a.edu/x', 'https://a.edu:8443/x', 'https://[::1]/x', 'https://intranet/x', 'nope'])
      expect((await ics(t, { url })).status).toBe(400)
    expect((await ics(t, {})).status).toBe(400)
    expect((await t.call('/api/ics', { method: 'GET' })).status).toBe(405)
  })
  it('answers 422 for non-calendars and 502 for upstream errors, 413 for big files', async () => {
    const t = setup()
    let n = 0
    const r = (f: typeof fetch) => t.call('/api/ics', post(good, { 'CF-Connecting-IP': `10.0.0.${++n}` }), { fetch: f })
    expect((await r(async () => new Response('<html>'))).status).toBe(422)
    expect((await r(async () => new Response('x', { status: 500 }))).status).toBe(502)
    expect((await r(async () => new Response('BEGIN:VCALENDAR' + 'x'.repeat(5 * 1024 * 1024 + 5)))).status).toBe(413)
    expect((await r(async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1/' } }))).status).toBe(502)
    const ok = await r(feed())
    expect(ok.status).toBe(200)
    expect(ok.headers.get('Content-Type')).toContain('text/calendar')
  })
  it('anonymous: 3 a day then 429; invalid requests do not count; new UTC day resets', async () => {
    const t = setup()
    for (let i = 0; i < 5; i++) await ics(t, { url: 'http://bad' })
    for (let i = 0; i < 3; i++) expect((await ics(t, good)).status).toBe(200)
    const r = await ics(t, good)
    expect(r.status).toBe(429)
    expect(await r.json()).toEqual({ error: 'limit', limit: 3, scope: 'network' })
    expect((await ics(t, good, { 'CF-Connecting-IP': '9.9.9.9' })).status).toBe(200) // other address
    t.clock.now += 86400_000
    expect((await ics(t, good)).status).toBe(200)
  })
  it('supporter with a token gets 100 a day; a non-supporter token is still 3', async () => {
    const t = setup()
    const sup = await createSessionFor(t.env, t.store, t.full, { sub: 's', email: 's@x.com' })
    await t.call('/api/kofi', kofiBody({ email: 's@x.com' }))
    const auth = { Authorization: `Bearer ${sup.token}` }
    for (let i = 0; i < 100; i++) expect((await ics(t, good, auth)).status).toBe(200)
    expect((await ics(t, good, auth)).status).toBe(429)
    const free = await createSessionFor(t.env, t.store, t.full, { sub: 'f', email: 'f@x.com' })
    for (let i = 0; i < 3; i++) await ics(t, good, { Authorization: `Bearer ${free.token}`, 'CF-Connecting-IP': '5.5.5.5' })
    expect((await ics(t, good, { Authorization: `Bearer ${free.token}`, 'CF-Connecting-IP': '5.5.5.5' })).status).toBe(429)
  })
  it('parallel requests stay within the limit', async () => {
    const t = setup()
    const rs = await Promise.all(Array.from({ length: 10 }, () => ics(t, good)))
    expect(rs.filter((r) => r.status === 200)).toHaveLength(3)
    expect(rs.filter((r) => r.status === 429)).toHaveLength(7)
  })
  it('requests without CF-Connecting-IP share one bucket', async () => {
    const t = setup()
    const bare = () => t.call('/api/ics', post(good), { fetch: feed() })
    for (let i = 0; i < 3; i++) expect((await bare()).status).toBe(200)
    expect((await bare()).status).toBe(429)
  })
  it('IPv6 addresses share a bucket per /64', async () => {
    expect(normaliseIp('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe(normaliseIp('2001:db8:1:2::1'))
    expect(normaliseIp('1.2.3.4')).toBe('1.2.3.4')
    const t = setup()
    for (let i = 0; i < 3; i++) await ics(t, good, { 'CF-Connecting-IP': `2001:db8:1:2::${i + 1}` })
    expect((await ics(t, good, { 'CF-Connecting-IP': '2001:db8:1:2:ffff::9' })).status).toBe(429)
  })
  it('with a device id: 3 a day per device, others on the same network are not blocked, network ceiling 60', async () => {
    const t = setup()
    const dev = (id: string) => ({ 'X-Unstuck-Device': id })
    for (let i = 0; i < 3; i++) expect((await ics(t, good, dev('device-aaaa'))).status).toBe(200)
    expect((await ics(t, good, dev('device-aaaa'))).status).toBe(429)
    expect((await ics(t, good, dev('device-bbbb'))).status).toBe(200)
    for (let i = 0; i < 60; i++) await ics(t, good, dev(`dev-${i}-xxxxx`))
    expect((await ics(t, good, dev('device-zzzz'))).status).toBe(429)
  })
  it('429 bodies report the free limit and who was counted', async () => {
    const t = setup()
    const dev = (id: string) => ({ 'X-Unstuck-Device': id })
    for (let i = 0; i < 3; i++) await ics(t, good, dev('device-aaaa'))
    expect(await (await ics(t, good, dev('device-aaaa'))).json()).toEqual({ error: 'limit', limit: 3, scope: 'device' })
    for (let i = 0; i < 60; i++) await ics(t, good, dev(`dev-${i}-xxxxx`))
    const r = await ics(t, good, dev('device-zzzz'))
    expect(r.status).toBe(429)
    expect(await r.json()).toEqual({ error: 'limit', limit: 3, scope: 'network' })
  })
  it('a supporter over the limit gets scope account', async () => {
    const t = setup()
    const sup = await createSessionFor(t.env, t.store, t.full, { sub: 's2', email: 's2@x.com' })
    await t.call('/api/kofi', kofiBody({ email: 's2@x.com' }))
    const auth = { Authorization: `Bearer ${sup.token}` }
    for (let i = 0; i < 100; i++) await ics(t, good, auth)
    expect(await (await ics(t, good, auth)).json()).toEqual({ error: 'limit', limit: 100, scope: 'account' })
  })
  it('purges counter rows older than yesterday', async () => {
    const t = setup()
    await t.store.incrementAndGet('k', '2026-06-07')
    await t.store.incrementAndGet('k', '2026-06-09')
    expect(await bump(t.store, 'k', NOW)).toBe(1) // today is 2026-06-10
    await purgeOld(t.store, NOW)
    expect(await t.store.getCount('k', '2026-06-07')).toBe(0)
    expect(await t.store.getCount('k', '2026-06-09')).toBe(1)
    expect(await t.store.getCount('k', '2026-06-10')).toBe(1)
  })
})

describe('CORS', () => {
  it('echoes a listed origin only', async () => {
    const t = setup()
    const ok = await t.call('/api/me', { headers: { Origin: 'https://vbatman08.github.io' } })
    expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('https://vbatman08.github.io')
    expect(ok.headers.get('Access-Control-Allow-Credentials')).toBeNull()
    const bad = await t.call('/api/me', { headers: { Origin: 'https://evil.example' } })
    expect(bad.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })
  it('answers preflight', async () => {
    const t = setup()
    const p = await t.call('/api/ics', { method: 'OPTIONS', headers: { Origin: 'https://vbatman08.github.io', 'Access-Control-Request-Method': 'POST' } })
    expect(p.status).toBe(204)
    expect(p.headers.get('Access-Control-Allow-Headers')).toBe('Authorization, Content-Type, X-Unstuck-Device')
    const q = await t.call('/api/ics', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } })
    expect(q.status).toBe(204)
    expect(q.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })
  it('has no dev shortcut in the production router', async () => {
    const t = setup()
    expect((await t.call('/api/dev/login', post({ email: 'a@b.com' }))).status).toBe(404)
  })
})

describe('calendar relay: user agent, reasons, failed tries', () => {
  const url = 'https://canvas.example.edu/feed.ics'
  const okText = 'BEGIN:VCALENDAR\nEND:VCALENDAR'
  const ics = (t: ReturnType<typeof setup>, f: typeof fetch, headers: Record<string, string> = {}) =>
    t.call('/api/ics', post({ url }, { 'CF-Connecting-IP': '1.2.3.4', ...headers }), { fetch: f })
  const reasonOf = async (f: typeof fetch) => {
    const r = await ics(setup(), f)
    return { status: r.status, body: (await r.json()) as { error: string; reason: string } }
  }

  it('sends the User-Agent on every hop of a redirect', async () => {
    const seen: Array<string | null> = []
    const f = (async (u: string, init: RequestInit) => {
      seen.push(new Headers(init.headers).get('User-Agent'))
      if (u === url) return new Response(null, { status: 302, headers: { location: 'https://cdn.example.edu/a.ics' } })
      if (u === 'https://cdn.example.edu/a.ics') return new Response(null, { status: 301, headers: { location: '/b.ics' } })
      return new Response(okText)
    }) as unknown as typeof fetch
    const r = await fetchCalendar(new URL(url), f)
    expect(r.ok).toBe(true)
    expect(seen).toEqual([USER_AGENT, USER_AGENT, USER_AGENT])
    expect(USER_AGENT).toBe('Unstuck-Calendar/1.0')
  })
  it('still refuses a redirect to a private address', async () => {
    const f = (async () => new Response(null, { status: 302, headers: { location: 'https://10.0.0.1/x' } })) as unknown as typeof fetch
    expect(await fetchCalendar(new URL(url), f)).toMatchObject({ ok: false, status: 502, reason: 'badredirect' })
  })
  it('answers each failure reason with the right status', async () => {
    expect(await reasonOf(async () => new Response('', { status: 403 }))).toMatchObject({ status: 502, body: { reason: 'refused' } })
    expect(await reasonOf(async () => new Response('', { status: 401 }))).toMatchObject({ status: 502, body: { reason: 'refused' } })
    expect(await reasonOf(async () => new Response('', { status: 404 }))).toMatchObject({ status: 502, body: { reason: 'notfound' } })
    expect(await reasonOf(async () => new Response('', { status: 410 }))).toMatchObject({ status: 502, body: { reason: 'notfound' } })
    expect(await reasonOf(async () => new Response('', { status: 500 }))).toMatchObject({ status: 502, body: { reason: 'upstream' } })
    expect(await reasonOf(async () => new Response('', { status: 503 }))).toMatchObject({ status: 502, body: { reason: 'upstream' } })
    expect(await reasonOf(async () => { throw new Error('net') })).toMatchObject({ status: 502, body: { reason: 'upstream' } })
    expect(await reasonOf(async () => new Response('', { status: 400 }))).toMatchObject({ status: 502, body: { reason: 'badrequest' } })
    expect(await reasonOf(async () => new Response('', { status: 429 }))).toMatchObject({ status: 502, body: { reason: 'badrequest' } })
    expect(await reasonOf(async () => new Response(null, { status: 302 }))).toMatchObject({ status: 502, body: { reason: 'badredirect' } })
    expect(await reasonOf(async () => new Response(null, { status: 302, headers: { location: 'https://10.0.0.1/x' } }))).toMatchObject({ status: 502, body: { reason: 'badredirect' } })
    expect(await reasonOf(async () => new Response(null, { status: 302, headers: { location: url } }))).toMatchObject({ status: 502, body: { reason: 'badredirect' } }) // too many redirects
    expect(await reasonOf(async () => new Response('<html>'))).toMatchObject({ status: 422, body: { reason: 'notcalendar' } })
    expect(await reasonOf(async () => new Response('x'.repeat(5 * 1024 * 1024 + 1)))).toMatchObject({ status: 413, body: { reason: 'toolarge' } })
  })
  it('accepts a feed just under 5 MB', async () => {
    const r = await ics(setup(), async () => new Response('BEGIN:VCALENDAR' + 'x'.repeat(4 * 1024 * 1024)))
    expect(r.status).toBe(200)
  })
  it('times out after 25 seconds with reason timeout', async () => {
    expect(TIMEOUT_MS).toBe(25_000)
    vi.useFakeTimers()
    try {
      const f = ((_u: string, init: RequestInit) =>
        new Promise((_res, rej) => init.signal?.addEventListener('abort', () => rej(new Error('aborted'))))) as unknown as typeof fetch
      const p = fetchCalendar(new URL(url), f)
      await vi.advanceTimersByTimeAsync(24_999)
      let settled = false
      void p.then(() => (settled = true))
      await Promise.resolve()
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(2)
      expect(await p).toMatchObject({ ok: false, status: 502, reason: 'timeout' })
    } finally {
      vi.useRealTimers()
    }
  })
  it('a failed fetch leaves the daily count unchanged', async () => {
    const t = setup()
    const bad = (async () => new Response('', { status: 403 })) as unknown as typeof fetch
    const good = (async () => new Response(okText)) as unknown as typeof fetch
    for (let i = 0; i < 5; i++) expect((await ics(t, bad)).status).toBe(502)
    for (let i = 0; i < 3; i++) expect((await ics(t, good)).status).toBe(200)
    expect((await ics(t, good)).status).toBe(429)
  })
  const supporter = async (t: ReturnType<typeof setup>, sub: string) => {
    const email = `${sub}@x.com`
    const sess = await createSessionFor(t.env, t.store, t.full, { sub, email })
    await t.call('/api/kofi', kofiBody({ email, kofi_transaction_id: `tx-${sub}` }))
    return { Authorization: `Bearer ${sess.token}` }
  }
  const countOf = async (t: ReturnType<typeof setup>, key: string) => t.store.getCount(key, dayOf(t.clock.now))
  const ipKey = async (t: ReturnType<typeof setup>, prefix: string, ip = '1.2.3.4') => `${prefix}${await hashIp(t.env.SESSION_SECRET ?? '', ip)}`

  it('not signed in: failed tries stop at 40 a day per network with a failed-scope 429, and reset next day', async () => {
    const t = setup()
    const bad = (async () => new Response('', { status: 404 })) as unknown as typeof fetch
    const dev = (n: number) => ({ 'X-Unstuck-Device': `device-${n}-abcd` })
    for (let i = 0; i < 40; i++) expect((await ics(t, bad, dev(i))).status).toBe(502)
    const r = await ics(t, bad, dev(99))
    expect(r.status).toBe(429)
    expect(await r.json()).toEqual({ error: 'limit', scope: 'failed' })
    expect((await ics(t, bad, { 'CF-Connecting-IP': '8.8.8.8' })).status).toBe(502) // other network
    t.clock.now += 86400_000
    expect((await ics(t, bad)).status).toBe(502)
  })
  it('signed in: failed tries stop at 20 a day per account and never touch the network key', async () => {
    const t = setup()
    const auth = await supporter(t, 'acct1')
    const bad = (async () => new Response('', { status: 404 })) as unknown as typeof fetch
    for (let i = 0; i < 20; i++) expect((await ics(t, bad, auth)).status).toBe(502)
    const r = await ics(t, bad, auth)
    expect(r.status).toBe(429)
    expect(await r.json()).toEqual({ error: 'limit', scope: 'failed' })
    expect(await countOf(t, await ipKey(t, 'f:'))).toBe(0)
    for (let i = 0; i < 40; i++) expect((await ics(t, bad)).status).toBe(502)
    expect((await ics(t, bad)).status).toBe(429)
  })
  it('a success gives the failed-tries slot back', async () => {
    const t = setup()
    const good = (async () => new Response(okText)) as unknown as typeof fetch
    expect((await ics(t, good)).status).toBe(200)
    expect(await countOf(t, await ipKey(t, 'f:'))).toBe(0)
  })
  it('30 concurrent failing requests make at most 20 upstream fetches (account ceiling)', async () => {
    const t = setup()
    const auth = await supporter(t, 'acct2')
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    let calls = 0
    const held = (async () => {
      calls++
      await gate
      return new Response('', { status: 403 })
    }) as unknown as typeof fetch
    const all = Array.from({ length: 30 }, () => ics(t, held, auth))
    await vi.waitFor(() => expect(calls).toBe(20))
    await new Promise((r) => setTimeout(r, 20))
    expect(calls).toBe(20)
    release()
    const rs = await Promise.all(all)
    expect(calls).toBeLessThanOrEqual(20)
    expect(rs.filter((r) => r.status === 429)).toHaveLength(10)
    expect(rs.filter((r) => r.status === 502)).toHaveLength(20)
  })
  it('a failure only gives back what it took: a request turned away in between does not lock the user out', async () => {
    const t = setup()
    const good = (async () => new Response(okText)) as unknown as typeof fetch
    for (let i = 0; i < 2; i++) expect((await ics(t, good)).status).toBe(200)
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    let started = false
    const held = (async () => {
      started = true
      await gate
      return new Response('', { status: 403 })
    }) as unknown as typeof fetch
    const a = ics(t, held)
    await vi.waitFor(() => expect(started).toBe(true))
    expect((await ics(t, good)).status).toBe(429)
    release()
    expect((await a).status).toBe(502)
    expect((await ics(t, good)).status).toBe(200)
    expect((await ics(t, good)).status).toBe(429)
  })
  it('a 429 leaves every count unchanged', async () => {
    const t = setup()
    const good = (async () => new Response(okText)) as unknown as typeof fetch
    const dev = { 'X-Unstuck-Device': 'device-aaaa' }
    for (let i = 0; i < 3; i++) await ics(t, good, dev)
    const keys = [await ipKey(t, 'f:'), await ipKey(t, 'i:'), `d:${await hashIp(t.env.SESSION_SECRET ?? '', '1.2.3.4|device-aaaa')}`]
    const before = await Promise.all(keys.map((k) => countOf(t, k)))
    expect((await ics(t, good, dev)).status).toBe(429)
    expect(await Promise.all(keys.map((k) => countOf(t, k)))).toEqual(before)
    for (let i = 0; i < 60; i++) await ics(t, good, { 'X-Unstuck-Device': `dev-${i}-xxxxx` })
    const mid = await Promise.all(keys.map((k) => countOf(t, k)))
    expect((await ics(t, good, { 'X-Unstuck-Device': 'device-zzzz' })).status).toBe(429)
    expect(await Promise.all(keys.map((k) => countOf(t, k)))).toEqual(mid)
    const t2 = setup()
    const bad = (async () => new Response('', { status: 404 })) as unknown as typeof fetch
    for (let i = 0; i < 40; i++) await ics(t2, bad)
    expect((await ics(t2, bad)).status).toBe(429)
    expect(await countOf(t2, await ipKey(t2, 'f:'))).toBe(40)
    expect(await countOf(t2, await ipKey(t2, 'i:'))).toBe(0)
  })
  it('a timeout while the body is being read ends with reason timeout', async () => {
    vi.useFakeTimers()
    try {
      const f = (async () => new Response(new ReadableStream({ start() {} }), { status: 200 })) as unknown as typeof fetch
      const p = fetchCalendar(new URL(url), f)
      await vi.advanceTimersByTimeAsync(TIMEOUT_MS - 1)
      let settled = false
      void p.then(() => (settled = true))
      await Promise.resolve()
      expect(settled).toBe(false)
      await vi.advanceTimersByTimeAsync(2)
      expect(await p).toMatchObject({ ok: false, status: 502, reason: 'timeout' })
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('owner account', () => {
  const owners = { OWNER_EMAILS: '  Boss@Example.com , other@x.org ' }
  it('an owner email (any case, spaces around commas) is a supporter with no donation', async () => {
    const t = setup(owners)
    const s = await createSessionFor(t.env, t.store, t.full, { sub: 'o1', email: 'BOSS@example.COM' })
    expect(s.supporterUntil).toBe('2099-12-31')
    expect(s.owner).toBe(true)
    const m = await (await t.call('/api/me', { headers: { Authorization: `Bearer ${s.token}` } })).json()
    expect(m).toMatchObject({ supporterUntil: '2099-12-31', owner: true })
    const s2 = await createSessionFor(t.env, t.store, t.full, { sub: 'o2', email: 'other@x.org' })
    expect(s2.owner).toBe(true)
  })
  it('an owner gets the supporter limit of 100 on /api/ics', async () => {
    const t = setup(owners)
    const s = await createSessionFor(t.env, t.store, t.full, { sub: 'o1', email: 'boss@example.com' })
    const f = (async () => new Response('BEGIN:VCALENDAR')) as unknown as typeof fetch
    const go = () => t.call('/api/ics', post({ url: 'https://canvas.example.edu/f.ics' }, { Authorization: `Bearer ${s.token}`, 'CF-Connecting-IP': '1.2.3.4' }), { fetch: f })
    for (let i = 0; i < 100; i++) expect((await go()).status).toBe(200)
    const r = await go()
    expect(r.status).toBe(429)
    expect(await r.json()).toMatchObject({ limit: 100, scope: 'account' })
  })
  it('a non-owner is unchanged, and an empty or missing list makes nobody an owner', async () => {
    for (const env of [owners, { OWNER_EMAILS: '' }, {}]) {
      const t = setup(env)
      const s = await createSessionFor(t.env, t.store, t.full, { sub: 'u1', email: 'kid@x.com' })
      expect(s.supporterUntil).toBeNull()
      expect(s).not.toHaveProperty('owner')
      const m = await (await t.call('/api/me', { headers: { Authorization: `Bearer ${s.token}` } })).json()
      expect(m).toEqual({ email: 'kid@x.com', supporterUntil: null, code: s.code })
    }
  })
})

describe('plan sync and link codes', () => {
  const owners = { OWNER_EMAILS: 'boss@example.com' }
  const goodState = (extra: Record<string, unknown> = {}) => ({
    schemaVersion: 1, tasks: [], courses: [], weeklyBlocks: [], busy: [], feeds: [], workLog: [], homeworkDone: [], pushLog: [], ignoredUids: [], dayBlocks: {}, ...extra,
  })
  let putN = 0
  beforeEach(() => {
    putN = 0
  })
  const put = (base: unknown, state: unknown, token?: string, headers: Record<string, string> = {}, client = 'client-aaaa'): RequestInit => ({
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: JSON.stringify({ base, state, client, put: `put-${++putN}-xxxx` }),
  })
  const auth = (token: string, method = 'GET'): RequestInit => ({ method, headers: { Authorization: `Bearer ${token}` } })
  const owner = async (t: ReturnType<typeof setup>) => (await createSessionFor(t.env, t.store, t.full, { sub: 'o1', email: 'boss@example.com' })).token

  it('401 without a session, 403 for a non-owner, and 403 once the owner is removed', async () => {
    const t = setup(owners)
    for (const [path, init] of [['/api/plan', {}], ['/api/plan', put(0, goodState())], ['/api/plan', { method: 'DELETE' }], ['/api/link', { method: 'POST' }]] as const) {
      expect((await t.call(path, init)).status).toBe(401)
    }
    const kid = (await createSessionFor(t.env, t.store, t.full, { sub: 'u1', email: 'kid@x.com' })).token
    expect((await t.call('/api/plan', auth(kid))).status).toBe(403)
    expect((await t.call('/api/plan', put(0, goodState(), kid))).status).toBe(403)
    expect((await t.call('/api/link', auth(kid, 'POST'))).status).toBe(403)
    const tok = await owner(t)
    expect((await t.call('/api/plan', auth(tok))).status).toBe(200)
    t.env.OWNER_EMAILS = ''
    expect((await t.call('/api/plan', auth(tok))).status).toBe(403)
  })

  it('first save, read, since, stale base, delete', async () => {
    const t = setup(owners)
    const tok = await owner(t)
    expect(await (await t.call('/api/plan', auth(tok))).json()).toEqual({ rev: 0, state: null, lastPut: null })
    const s1 = goodState({ marker: 1 })
    const r1 = await t.call('/api/plan', put(0, s1, tok))
    expect(await r1.json()).toMatchObject({ rev: NOW })
    expect(await (await t.call('/api/plan', auth(tok))).json()).toEqual({ rev: NOW, state: s1, lastPut: null })
    expect(await (await t.call('/api/plan?since=' + NOW, auth(tok))).json()).toEqual({ rev: NOW, unchanged: true, lastPut: null })
    expect(await (await t.call('/api/plan?since=0', auth(tok))).json()).toEqual({ rev: NOW, state: s1, lastPut: null })
    // stale base: 0 again, and a base that is ahead
    const stale = await t.call('/api/plan', put(0, goodState({ marker: 2 }), tok))
    expect(stale.status).toBe(409)
    expect(await stale.json()).toEqual({ rev: NOW, state: s1, lastPut: 'put-1-xxxx' })
    expect((await t.call('/api/plan', put(NOW + 5, goodState(), tok))).status).toBe(409)
    expect(await (await t.call('/api/plan', put(NOW, goodState({ marker: 3 }), tok))).json()).toMatchObject({ rev: NOW + 1 })
    expect((await t.call('/api/plan', auth(tok, 'DELETE'))).status).toBe(204)
    expect(await (await t.call('/api/plan', auth(tok))).json()).toEqual({ rev: 0, state: null, lastPut: null })
    expect((await t.call('/api/plan', put(NOW + 1, goodState(), tok))).status).toBe(409) // the old base is refused
    expect((await t.call('/api/plan', put(NOW, goodState(), tok))).status).toBe(409)
    t.clock.now += 5
    const again = await (await t.call('/api/plan', put(0, goodState(), tok))).json()
    expect(again.rev).toBe(NOW + 5)
    expect(again.rev).toBeGreaterThan(NOW + 1) // never repeats an earlier revision
  })

  it('two saves at once with the same base: exactly one wins', async () => {
    const t = setup(owners)
    const tok = await owner(t)
    const rs = await Promise.all([t.call('/api/plan', put(0, goodState({ a: 1 }), tok)), t.call('/api/plan', put(0, goodState({ a: 2 }), tok))])
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409])
    await t.call('/api/plan', put(0, goodState(), tok)) // already 409
    const rs2 = await Promise.all([t.call('/api/plan', put(NOW, goodState({ b: 1 }), tok)), t.call('/api/plan', put(NOW, goodState({ b: 2 }), tok))])
    expect(rs2.map((r) => r.status).sort()).toEqual([200, 409])
    expect((await (await t.call('/api/plan', auth(tok))).json()).rev).toBe(NOW + 1)
  })

  it('records the last accepted put per client; a refused save records nothing', async () => {
    const t = setup(owners)
    const tok = await owner(t)
    const body = (base: number, client: unknown, p: unknown) => ({ method: 'PUT', headers: { Authorization: `Bearer ${tok}` }, body: JSON.stringify({ base, state: goodState(), client, put: p }) })
    const get = async (client: string) => (await (await t.call(`/api/plan?since=0&client=${client}`, auth(tok))).json()).lastPut
    expect((await t.call('/api/plan', body(0, 'client-aaaa', 'put-one-aaaa'))).status).toBe(200)
    expect((await t.call('/api/plan', body(NOW, 'client-bbbb', 'put-two-bbbb'))).status).toBe(200)
    expect(await get('client-aaaa')).toBe('put-one-aaaa')
    expect(await get('client-bbbb')).toBe('put-two-bbbb')
    expect(await get('client-cccc')).toBeNull()
    expect((await (await t.call('/api/plan?since=' + (NOW + 1) + '&client=client-aaaa', auth(tok))).json())).toEqual({ rev: NOW + 1, unchanged: true, lastPut: 'put-one-aaaa' })
    const refused = await t.call('/api/plan', body(NOW, 'client-aaaa', 'put-three-aaa'))
    expect(refused.status).toBe(409)
    expect((await refused.json()).lastPut).toBe('put-one-aaaa')
    expect(await get('client-aaaa')).toBe('put-one-aaaa')
    expect(await (await t.call('/api/plan?since=0', auth(tok))).json()).toMatchObject({ lastPut: null }) // no client asked
    for (const [c, p] of [[undefined, 'put-four-aaa'], ['client-aaaa', undefined], ['SHORT', 'put-four-aaa'], ['a"]b-cccccccc', 'put-four-aaa'], ['client-aaaa', 'x'.repeat(41)]]) {
      expect((await t.call('/api/plan', body(NOW + 1, c, p))).status).toBe(400)
    }
    await t.call('/api/plan', auth(tok, 'DELETE'))
    expect(await get('client-aaaa')).toBeNull()
  })

  it('refuses a plan the clients could not read (missing dayBlocks), storing nothing', async () => {
    const t = setup(owners)
    const tok = await owner(t)
    const { dayBlocks: _d, ...noDay } = goodState()
    expect((await t.call('/api/plan', put(0, noDay, tok))).status).toBe(400)
    expect((await t.call('/api/plan', put(0, goodState({ tasks: [{ id: 5 }] }), tok))).status).toBe(400)
    expect(await t.store.getPlan('o1')).toBeNull()
    // newer unknown fields are stored as sent
    await t.call('/api/plan', put(0, goodState({ newerField: { a: 1 } }), tok))
    expect((await (await t.call('/api/plan', auth(tok))).json()).state.newerField).toEqual({ a: 1 })
  })

  it('refuses bad shapes and bases (400) and oversize plans (413) without echoing content', async () => {
    const t = setup(owners)
    const tok = await owner(t)
    const bad = [
      put(0, null, tok), put(0, [], tok), put(0, { ...goodState(), schemaVersion: 2 }, tok), put(0, { ...goodState(), workLog: undefined }, tok),
      put(0, { ...goodState(), tasks: {} }, tok), put('0', goodState(), tok), put(-1, goodState(), tok), put(1.5, goodState(), tok), put(undefined, goodState(), tok),
      { method: 'PUT', headers: { Authorization: `Bearer ${tok}` }, body: 'not json SECRET-PLAN-TEXT' },
    ]
    for (const init of bad) {
      const r = await t.call('/api/plan', init)
      expect(r.status).toBe(400)
      expect(await r.text()).not.toContain('SECRET')
    }
    const big = goodState({ pad: 'x'.repeat(1_500_000) })
    expect((await t.call('/api/plan', put(0, big, tok))).status).toBe(413)
    // multibyte: 600,000 three-byte characters is 1.8 MB of UTF-8 but only 600,000 characters
    expect((await t.call('/api/plan', put(0, goodState({ pad: '€'.repeat(600_000) }), tok))).status).toBe(413)
    // early refusal on Content-Length alone
    expect((await t.call('/api/plan', put(0, goodState(), tok, { 'Content-Length': '1500001' }))).status).toBe(413)
    expect((await t.call('/api/plan', put(0, goodState({ pad: 'x'.repeat(1_000_000) }), tok))).status).toBe(200)
  })

  it('removes feed urls before storing', async () => {
    const t = setup(owners)
    const tok = await owner(t)
    await t.call('/api/plan', put(0, goodState({ feeds: [{ id: 'f1', kind: 'canvas', label: 'Canvas', url: 'https://secret.example/feed.ics' }] }), tok))
    const got = await (await t.call('/api/plan', auth(tok))).json()
    expect(got.state.feeds).toEqual([{ id: 'f1', kind: 'canvas', label: 'Canvas' }])
    expect(JSON.stringify((await t.store.getPlan('o1'))?.data)).not.toContain('secret.example')
  })

  const IP = { 'CF-Connecting-IP': '5.6.7.8' }
  const claim = (t: ReturnType<typeof setup>, code: string, headers: Record<string, string> = IP) => t.call('/api/link/claim', post({ code }, headers))
  const newCode = async (t: ReturnType<typeof setup>, tok: string) => (await (await t.call('/api/link', auth(tok, 'POST'))).json()) as { code: string; expiresInSec: number }

  it('creates a code, claims it once with the same answer as sign-in, and stores only a hash', async () => {
    const t = setup(owners)
    const tok = await owner(t)
    const { code, expiresInSec } = await newCode(t, tok)
    expect(expiresInSec).toBe(600)
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$/)
    const r = await claim(t, ` ${code.slice(0, 5).toLowerCase()}-${code.slice(5)} `)
    expect(r.status).toBe(200)
    const s = await r.json()
    expect(s).toMatchObject({ email: 'boss@example.com', owner: true, supporterUntil: '2099-12-31' })
    expect(Object.keys(s).sort()).toEqual(['code', 'email', 'owner', 'supporterUntil', 'token'])
    const me = await t.call('/api/plan', auth(s.token))
    expect(me.status).toBe(200)
    const again = await claim(t, code)
    expect(again.status).toBe(401)
    expect(await sha(code)).not.toBe(code)
    expect(await t.store.claimLink(code, NOW)).toBeNull()
  })
  const sha = async (x: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x)))].map((b) => b.toString(16).padStart(2, '0')).join('')

  it('wrong, used and expired codes all look the same', async () => {
    const t = setup(owners)
    const tok = await owner(t)
    const a = await newCode(t, tok)
    t.clock.now += 600_001
    const expired = await claim(t, a.code)
    const wrong = await claim(t, 'ZZZZZZZZZZ')
    const b = await newCode(t, tok)
    await claim(t, b.code)
    const used = await claim(t, b.code)
    for (const r of [expired, wrong, used]) expect(r.status).toBe(401)
    const bodies = await Promise.all([expired, wrong, used].map((r) => r.text()))
    expect(new Set(bodies).size).toBe(1)
  })

  it('a newer code replaces the older one, and expired rows are cleaned', async () => {
    const t = setup(owners)
    const tok = await owner(t)
    const a = await newCode(t, tok)
    const b = await newCode(t, tok)
    expect((await claim(t, a.code)).status).toBe(401)
    expect((await claim(t, b.code)).status).toBe(200)
    const c = await newCode(t, tok)
    t.clock.now += 700_000
    await newCode(t, tok) // cleans the expired one
    expect(await t.store.claimLink(await sha(c.code), t.clock.now - 700_000)).toBeNull()
  })

  it('counts every try per network: 30 a day, then 429, even for a good code', async () => {
    const t = setup(owners)
    const tok = await owner(t)
    for (let i = 0; i < 30; i++) expect((await claim(t, 'AAAAAAAAAA')).status).toBe(401)
    const { code } = await newCode(t, tok)
    expect((await claim(t, code)).status).toBe(429)
    expect((await claim(t, code, { 'CF-Connecting-IP': '9.9.9.9' })).status).toBe(200) // another network is fine
    t.clock.now += 86_400_000
    expect((await claim(t, 'AAAAAAAAAA')).status).toBe(401) // new day
  })

  it('refuses a claim when the owner was removed first, or the account is gone', async () => {
    const t = setup(owners)
    const tok = await owner(t)
    const a = await newCode(t, tok)
    t.env.OWNER_EMAILS = ''
    expect((await claim(t, a.code)).status).toBe(401)
    t.env.OWNER_EMAILS = 'boss@example.com'
    const b = await newCode(t, tok)
    await t.store.deleteAccount('o1')
    expect((await claim(t, b.code)).status).toBe(401)
  })

  it('deleting the account clears the plan and link codes', async () => {
    const t = setup(owners)
    const tok = await owner(t)
    await t.call('/api/plan', put(0, goodState(), tok))
    const { code } = await newCode(t, tok)
    expect((await t.call('/api/me', auth(tok, 'DELETE'))).status).toBe(204)
    expect(await t.store.getPlan('o1', 'client-aaaa')).toBeNull()
    expect(await t.store.claimLink(await sha(code), NOW)).toBeNull()
  })

  it('CORS preflight allows PUT', async () => {
    const t = setup(owners)
    const r = await t.call('/api/plan', { method: 'OPTIONS', headers: { Origin: 'https://vbatman08.github.io' } })
    expect(r.headers.get('Access-Control-Allow-Methods')).toContain('PUT')
  })
})
