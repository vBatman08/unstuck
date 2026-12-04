import { defaultDeps, handle } from './app.ts'
import { createMemoryStore } from './store-memory.ts'
import { b64u } from './token.ts'
import type { Deps, Env, Store } from './types.ts'

export const NOW = Date.UTC(2026, 5, 10, 12, 0, 0)
export const CLIENT_ID = 'client-123.apps.googleusercontent.com'

export function setup(over: Partial<Env> = {}) {
  const clock = { now: NOW }
  let ctr = 1
  const env: Env = {
    SESSION_SECRET: 'test-secret-test-secret',
    KOFI_VERIFICATION_TOKEN: 'kofi-tok',
    GOOGLE_CLIENT_ID: CLIENT_ID,
    ALLOWED_ORIGINS: 'https://vbatman08.github.io',
    ...over,
  }
  const store: Store = createMemoryStore()
  const deps: Partial<Deps> = {
    now: () => clock.now,
    randomBytes: (n) => Uint8Array.from({ length: n }, () => (ctr = (ctr * 37 + 11) % 248)),
  }
  const full: Deps = { ...defaultDeps, ...deps }
  const call = (path: string, init: RequestInit = {}, d: Partial<Deps> = {}) =>
    handle(new Request(`https://x.test${path}`, init), env, store, { ...deps, ...d })
  return { env, store, deps, full, clock, call }
}

export const post = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body),
})

export const kofiBody = (o: Record<string, unknown>): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    data: JSON.stringify({ verification_token: 'kofi-tok', kofi_transaction_id: 't1', type: 'Donation', email: 'a@b.com', message: '', timestamp: '2026-06-10T10:00:00Z', ...o }),
  }).toString(),
})

export async function makeKey() {
  const pair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  )
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' }
  const sign = async (claims: Record<string, unknown>, header: Record<string, unknown> = { alg: 'RS256', kid: 'k1' }) => {
    const enc = new TextEncoder()
    const input = `${b64u(enc.encode(JSON.stringify(header)))}.${b64u(enc.encode(JSON.stringify(claims)))}`
    const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, enc.encode(input)))
    return `${input}.${b64u(sig)}`
  }
  return { jwk, sign, keys: { keys: [jwk], maxAgeSeconds: 3600 } }
}
