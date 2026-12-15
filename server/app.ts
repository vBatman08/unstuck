import { normalizeState } from '../src/lib/backup.ts'
import { withCors } from './cors.ts'
import { fetchCalendar, validate } from './ics.ts'
import { fetchGoogleKeys, verifyGoogleIdToken } from './google.ts'
import { creditDonation, parseKofi } from './kofi.ts'
import { FAILED_LIMIT_ACCOUNT, FAILED_LIMIT_NETWORK, FREE_LIMIT, NETWORK_LIMIT, SUPPORTER_LIMIT, addDays, bump, cleanDeviceId, dayOf, hashIp, normaliseIp, purgeOld, unbump } from './ratelimit.ts'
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

const OWNER_UNTIL = '2099-12-31'

/** True when this email is listed in OWNER_EMAILS (comma-separated, any case, spaces allowed). */
export function isOwner(env: Env, email: string): boolean {
  const e = email.trim().toLowerCase()
  return e !== '' && (env.OWNER_EMAILS ?? '').split(',').some((x) => x.trim().toLowerCase() === e)
}

async function supporterUntil(store: Store, email: string, env: Env): Promise<string | null> {
  if (isOwner(env, email)) return OWNER_UNTIL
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
  return sessionFor(env, store, deps, account)
}

/** The answer for a new session of an existing account (same shape for Google sign-in and a claimed link code). */
async function sessionFor(env: Env, store: Store, deps: Deps, account: Account): Promise<SessionInfo> {
  return {
    token: await signToken(env.SESSION_SECRET ?? '', account.sub, deps.now()),
    email: account.email,
    supporterUntil: await supporterUntil(store, account.email, env),
    code: account.code,
    ...(isOwner(env, account.email) ? { owner: true as const } : {}),
  }
}

const ID_RE = /^[a-z0-9-]{8,40}$/
const MAX_PLAN = 1_500_000
const LINK_TTL_SEC = 600
const LINK_TRIES_PER_DAY = 30

const sha256Hex = async (text: string): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('')

function makeLinkCode(deps: Deps): string {
  let out = ''
  while (out.length < 10) {
    for (const b of deps.randomBytes(16)) {
      if (b < 248 && out.length < 10) out += CODE_ALPHABET[b % 31]
    }
  }
  return out
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Read a body as bytes; null when it is over the limit (refused early on Content-Length when sent). */
async function readBytes(request: Request, max: number): Promise<Uint8Array | null> {
  const len = request.headers.get('Content-Length')
  if (len !== null && /^\d+$/.test(len) && Number(len) > max) return null
  const buf = new Uint8Array(await request.arrayBuffer())
  return buf.byteLength > max ? null : buf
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
    // Every slot is taken before the fetch; a request that is turned away gives back everything it took, so a 429 leaves no trace.
    const taken: string[] = []
    const checkKeys: string[] = []
    let failedKey: string | null = null
    const now = deps.now()
    const giveBack = async (keys: string[]) => {
      if (store) for (const k of keys) await unbump(store, k, now)
    }
    if (store && env.SESSION_SECRET) {
      const account = await authed(request, env, store, deps)
      const ip = normaliseIp(request.headers.get('CF-Connecting-IP') ?? 'unknown')
      // Failed tries have their own ceiling: per account when signed in (20), per network otherwise (40).
      // The slot is reserved before fetching, so concurrent failing requests cannot beat the ceiling.
      failedKey = account ? `f:a:${account.sub}` : `f:${await hashIp(env.SESSION_SECRET, ip)}`
      if ((await bump(store, failedKey, now)) > (account ? FAILED_LIMIT_ACCOUNT : FAILED_LIMIT_NETWORK)) {
        await unbump(store, failedKey, now)
        return json(429, { error: 'limit', scope: 'failed' })
      }
      taken.push(failedKey)
      const checks: Array<[string, number, 'device' | 'network' | 'account']> = []
      if (account && isActive(await supporterUntil(store, account.email, env), now)) {
        checks.push([`a:${account.sub}`, SUPPORTER_LIMIT, 'account'])
      } else {
        const device = cleanDeviceId(request.headers.get('X-Unstuck-Device'))
        // With a device id: 3 a day per device, plus a higher ceiling for the whole network. Without: 3 a day per network.
        if (device) checks.push([`d:${await hashIp(env.SESSION_SECRET, ip + '|' + device)}`, FREE_LIMIT, 'device'])
        checks.push([`i:${await hashIp(env.SESSION_SECRET, ip)}`, device ? NETWORK_LIMIT : FREE_LIMIT, 'network'])
      }
      for (const [key, limit, scope] of checks) {
        const over = (await bump(store, key, now)) > limit
        taken.push(key)
        checkKeys.push(key)
        if (over) {
          await giveBack(taken)
          // Free users are always told the free limit (3), even when the shared network ceiling is what stopped them.
          return json(429, { error: 'limit', limit: scope === 'account' ? limit : FREE_LIMIT, scope })
        }
      }
      await purgeOld(store, now)
    }

    let r: Awaited<ReturnType<typeof fetchCalendar>>
    try {
      r = await fetchCalendar(target, deps.fetch)
    } catch (e) {
      await giveBack(checkKeys)
      throw e
    }
    if (!r.ok) {
      // A failed fetch gives its checks back; the failed-tries slot stays used.
      await giveBack(checkKeys)
      return json(r.status, { error: r.error, reason: r.reason })
    }
    // A success gives the failed-tries slot back.
    if (failedKey) await giveBack([failedKey])
    return new Response(r.text, {
      status: 200,
      headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
    })
  }

  if (path === '/api/auth/google' || path === '/api/me' || path === '/api/kofi' || path === '/api/plan' || path === '/api/link' || path === '/api/link/claim') {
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
    return json(200, { email: account.email, supporterUntil: await supporterUntil(st, account.email, env), code: account.code, ...(isOwner(env, account.email) ? { owner: true } : {}) })
  }

  if (path === '/api/plan' || path === '/api/link') {
    const allowed = path === '/api/plan' ? ['GET', 'PUT', 'DELETE'] : ['POST']
    if (!allowed.includes(method)) return fail(405, `Use ${allowed.join(', ')}.`)
    const account = await authed(request, env, st, deps)
    if (!account) return fail(401, 'Not signed in.')
    if (!isOwner(env, account.email)) return fail(403, 'Not available for this account.')

    if (path === '/api/link') {
      const code = makeLinkCode(deps)
      const now = deps.now()
      await st.createLink(account.sub, await sha256Hex(code), now + LINK_TTL_SEC * 1000, now)
      return json(200, { code, expiresInSec: LINK_TTL_SEC })
    }
    if (method === 'DELETE') {
      await st.deletePlan(account.sub)
      return new Response(null, { status: 204 })
    }
    if (method === 'GET') {
      const sinceRaw = new URL(request.url).searchParams.get('since')
      const since = sinceRaw !== null && /^\d{1,15}$/.test(sinceRaw) ? Number(sinceRaw) : null
      const client = new URL(request.url).searchParams.get('client')
      const p = await st.getPlan(account.sub, client !== null && ID_RE.test(client) ? client : undefined)
      if (!p) return json(200, { rev: 0, state: null, lastPut: null })
      if (p.rev === since) return json(200, { rev: p.rev, unchanged: true, lastPut: p.lastPut })
      return json(200, { rev: p.rev, state: JSON.parse(p.data), lastPut: p.lastPut })
    }
    // PUT
    const bytes = await readBytes(request, MAX_PLAN)
    if (!bytes) return fail(413, 'Plan is too large.')
    let body: unknown
    try {
      body = JSON.parse(new TextDecoder().decode(bytes))
    } catch {
      return fail(400, 'Bad plan.')
    }
    const state = isObj(body) ? body.state : null
    const base = isObj(body) ? body.base : null
    if (typeof base !== 'number' || !Number.isSafeInteger(base) || base < 0) return fail(400, 'Bad plan.')
    const client = isObj(body) ? body.client : null
    const put = isObj(body) ? body.put : null
    if (typeof client !== 'string' || typeof put !== 'string' || !ID_RE.test(client) || !ID_RE.test(put)) return fail(400, 'Bad plan.')
    if (!isObj(state) || state.schemaVersion !== 1 || !Array.isArray(state.tasks) || !Array.isArray(state.courses) || !Array.isArray(state.workLog)) {
      return fail(400, 'Bad plan.')
    }
    if (Array.isArray(state.feeds)) {
      for (const f of state.feeds) if (isObj(f)) delete f.url // secret calendar links never leave the device
    }
    if (!normalizeState(structuredClone(state)).ok) return fail(400, 'Bad plan.') // clients could not read it; the stored copy stays as sent
    const rev = await st.putPlan(account.sub, base, JSON.stringify(state), new Date(deps.now()).toISOString(), client, put, deps.now())
    if (rev === null) {
      const p = await st.getPlan(account.sub, client)
      return json(409, p ? { rev: p.rev, state: JSON.parse(p.data), lastPut: p.lastPut } : { rev: 0, state: null, lastPut: null })
    }
    return json(200, { rev, lastPut: put })
  }

  if (path === '/api/link/claim') {
    if (method !== 'POST') return fail(405, 'Use POST.')
    const now = deps.now()
    // Every try is counted against the network first, right or wrong.
    const ip = normaliseIp(request.headers.get('CF-Connecting-IP') ?? 'unknown')
    const key = `l:${await hashIp(env.SESSION_SECRET ?? '', ip)}`
    if ((await bump(st, key, now)) > LINK_TRIES_PER_DAY) return json(429, { error: 'limit' })
    await purgeOld(st, now)
    let raw: unknown
    try {
      raw = ((await request.json()) as { code?: unknown })?.code
    } catch {
      raw = null
    }
    const wrong = () => fail(401, 'That code did not work.')
    if (typeof raw !== 'string' || raw.length > 64) return wrong()
    const code = raw.trim().toUpperCase().replace(/[-\s]/g, '')
    if (code.length !== 10) return wrong()
    const sub = await st.claimLink(await sha256Hex(code), now)
    const account = sub ? await st.getAccount(sub) : null
    if (!account || !isOwner(env, account.email)) return wrong()
    return json(200, await sessionFor(env, st, deps, account))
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
