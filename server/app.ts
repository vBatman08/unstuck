import { withCors } from './cors.ts'
import { fetchCalendar, validate } from './ics.ts'
import { fetchGoogleKeys, verifyGoogleIdToken } from './google.ts'
import { creditDonation, parseKofi } from './kofi.ts'
import { FREE_LIMIT, NETWORK_LIMIT, SUPPORTER_LIMIT, addDays, bump, cleanDeviceId, dayOf, hashIp, normaliseIp, purgeOld } from './ratelimit.ts'
import { safeEqualStrings, signToken, verifyToken } from './token.ts'
import type { Account, Deps, Env, SessionInfo, Store } from './types.ts'

export const defaultDeps: Deps = {
  now: () => Date.now(),
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
  fetchKeys: fetchGoogleKeys,
  fetch: (...args) => fetch(...args),
}

const MAX_BODY = 64 * 1024
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // no 0 O 1 I L

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const fail = (status: number, error: string): Response => json(status, { error })

function makeCode(deps: Deps): string {
  let out = ''
  while (out.length < 8) {
    for (const b of deps.randomBytes(16)) {
      if (b < 248 && out.length < 8) out += CODE_ALPHABET[b % 31] // 248 = 31 * 8, so no modulo bias
    }
  }
  return `UNSTUCK-${out}`
}

async function supporterUntil(store: Store, email: string): Promise<string | null> {
  const last = await store.lastDonation(email)
  return last ? addDays(last, 365) : null
}

const isActive = (until: string | null, nowMs: number): boolean => until !== null && until >= dayOf(nowMs)

/** Creates the account on first sign-in (or refreshes its email) and returns a session. Used by /api/auth/google and the dev login. */
export async function createSessionFor(
  env: Env,
  store: Store,
  deps: Deps,
  who: { sub: string; email: string },
): Promise<SessionInfo> {
  const email = who.email.trim().toLowerCase()
  let account = await store.getAccount(who.sub)
  if (!account) {
    let code = makeCode(deps)
    while (await store.getAccountByCode(code)) code = makeCode(deps)
    account = { sub: who.sub, email, code, created: dayOf(deps.now()) }
    await store.createAccount(account)
  } else if (account.email !== email) {
    await store.setEmail(account.sub, email)
    account = { ...account, email }
  }
  return {
    token: await signToken(env.SESSION_SECRET ?? '', account.sub, deps.now()),
    email: account.email,
    supporterUntil: await supporterUntil(store, account.email),
    code: account.code,
  }
}

async function readText(request: Request): Promise<string | null> {
  const text = await request.text()
  return text.length > MAX_BODY ? null : text
}

async function authed(request: Request, env: Env, store: Store, deps: Deps): Promise<Account | null> {
  const m = /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')
  if (!m || !env.SESSION_SECRET) return null
  const t = await verifyToken(env.SESSION_SECRET, m[1]!, deps.now())
  return t ? store.getAccount(t.sub) : null
}

async function route(request: Request, env: Env, store: Store | null, deps: Deps): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/\/+$/, '')
  const method = request.method
  const accountsReady = !!(store && env.SESSION_SECRET)

  if (path === '/api/ics') {
    if (method !== 'POST') return fail(405, 'Use POST.')
    let target: URL | null
    try {
      const body = (await request.json()) as { url?: unknown }
      target = typeof body?.url === 'string' ? validate(body.url.trim()) : null
    } catch {
      target = null
    }
    if (!target) return fail(400, 'Bad calendar link.')

    // Daily limit (UTC day). Skipped only when there is nowhere to count. Each check is one atomic increment.
    if (store && env.SESSION_SECRET) {
      const now = deps.now()
      const account = await authed(request, env, store, deps)
      const checks: Array<[string, number, 'device' | 'network' | 'account']> = []
      if (account && isActive(await supporterUntil(store, account.email), now)) {
        checks.push([`a:${account.sub}`, SUPPORTER_LIMIT, 'account'])
      } else {
        const ip = normaliseIp(request.headers.get('CF-Connecting-IP') ?? 'unknown')
        const device = cleanDeviceId(request.headers.get('X-Unstuck-Device'))
        // With a device id: 3 a day per device, plus a higher ceiling for the whole network. Without: 3 a day per network.
        if (device) checks.push([`d:${await hashIp(env.SESSION_SECRET, ip + '|' + device)}`, FREE_LIMIT, 'device'])
        checks.push([`i:${await hashIp(env.SESSION_SECRET, ip)}`, device ? NETWORK_LIMIT : FREE_LIMIT, 'network'])
      }
      for (const [key, limit, scope] of checks) {
        // Free users are always told the free limit (3), even when the shared network ceiling is what stopped them.
        if ((await bump(store, key, now)) > limit) return json(429, { error: 'limit', limit: scope === 'account' ? limit : FREE_LIMIT, scope })
      }
      await purgeOld(store, now)
    }

    const r = await fetchCalendar(target, deps.fetch)
    if (!r.ok) return fail(r.status, r.error)
    return new Response(r.text, {
      status: 200,
      headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
    })
  }

  if (path === '/api/auth/google' || path === '/api/me' || path === '/api/kofi') {
    if (!accountsReady) return fail(503, 'Accounts are not set up on this server.')
  }
  const st = store as Store

  if (path === '/api/auth/google') {
    if (method !== 'POST') return fail(405, 'Use POST.')
    if (!env.GOOGLE_CLIENT_ID) return fail(503, 'Accounts are not set up on this server.')
    let credential: unknown
    try {
      credential = ((await request.json()) as { credential?: unknown })?.credential
    } catch {
      credential = null
    }
    if (typeof credential !== 'string') return fail(401, 'Sign-in failed.')
    const who = await verifyGoogleIdToken(credential, env.GOOGLE_CLIENT_ID, deps)
    if (!who) return fail(401, 'Sign-in failed.')
    return json(200, await createSessionFor(env, st, deps, who))
  }

  if (path === '/api/me') {
    if (method !== 'GET' && method !== 'DELETE') return fail(405, 'Use GET or DELETE.')
    const account = await authed(request, env, st, deps)
    if (!account) return fail(401, 'Not signed in.')
    if (method === 'DELETE') {
      await st.deleteAccount(account.sub)
      return new Response(null, { status: 204 })
    }
    return json(200, { email: account.email, supporterUntil: await supporterUntil(st, account.email), code: account.code })
  }

  if (path === '/api/kofi') {
    if (method !== 'POST') return fail(405, 'Use POST.')
    if (!env.KOFI_VERIFICATION_TOKEN) return fail(503, 'Not set up.')
    const body = await readText(request)
    const p = body === null ? null : parseKofi(body)
    if (!p || !safeEqualStrings(p.token, env.KOFI_VERIFICATION_TOKEN)) return fail(401, 'Unauthorized.')
    await creditDonation(st, p, dayOf(deps.now()))
    return json(200, { ok: true })
  }

  return fail(404, 'Not found.')
}

/** Routes everything under /api/. Pass store = null when there is no database (account routes then answer 503). */
export async function handle(request: Request, env: Env, store: Store | null, deps: Partial<Deps> = {}): Promise<Response> {
  const d: Deps = { ...defaultDeps, ...deps }
  let res: Response
  if (request.method === 'OPTIONS') res = new Response(null, { status: 204 })
  else {
    try {
      res = await route(request, env, store, d)
    } catch {
      res = fail(500, 'Something went wrong.') // never echo the cause: it could contain private input
    }
  }
  return withCors(res, request, env.ALLOWED_ORIGINS)
}
