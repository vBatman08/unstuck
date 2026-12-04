import { describe, expect, it } from 'vitest'
import { createSessionFor } from './app.ts'
import { verifyGoogleIdToken } from './google.ts'
import { bump, purgeOld, normaliseIp } from './ratelimit.ts'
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
    expect((await r(async () => new Response('BEGIN:VCALENDAR' + 'x'.repeat(2 * 1024 * 1024 + 5)))).status).toBe(413)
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
