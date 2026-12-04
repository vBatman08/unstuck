import type { GoogleKeys } from './types.ts'
import { fromB64u } from './token.ts'

const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs'

// Keys are cached in module scope for as long as Google's Cache-Control max-age allows.
let cache: { keys: GoogleKeys; expires: number } | null = null

/** Default key fetcher: Google's published JWKS, cached per isolate. */
export async function fetchGoogleKeys(): Promise<GoogleKeys> {
  const now = Date.now()
  if (cache && cache.expires > now) return cache.keys
  const res = await fetch(JWKS_URL)
  if (!res.ok) throw new Error('keys unavailable')
  const body = (await res.json()) as { keys?: GoogleKeys['keys'] }
  const m = /max-age=(\d+)/i.exec(res.headers.get('cache-control') ?? '')
  const maxAgeSeconds = m ? Number(m[1]) : 300
  const keys: GoogleKeys = { keys: Array.isArray(body.keys) ? body.keys : [], maxAgeSeconds }
  cache = { keys, expires: now + maxAgeSeconds * 1000 }
  return keys
}

const decodeJson = (s: string): Record<string, unknown> | null => {
  const raw = fromB64u(s)
  if (!raw) return null
  try {
    const v: unknown = JSON.parse(new TextDecoder().decode(raw))
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/** Verifies a Google ID token. Returns the account key and lower-cased email, or null for any problem. */
export async function verifyGoogleIdToken(
  credential: string,
  clientId: string,
  deps: { now: () => number; fetchKeys: () => Promise<GoogleKeys> },
): Promise<{ sub: string; email: string } | null> {
  if (!clientId || credential.length > 8192) return null
  const parts = credential.split('.')
  if (parts.length !== 3) return null
  const [h, p, s] = parts as [string, string, string]
  const header = decodeJson(h)
  const claims = decodeJson(p)
  const sig = fromB64u(s)
  if (!header || !claims || !sig) return null
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null
  try {
    const { keys } = await deps.fetchKeys()
    const jwk = keys.find((k) => k.kid === header.kid)
    if (!jwk) return null
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig as BufferSource, new TextEncoder().encode(`${h}.${p}`))
    if (!ok) return null
  } catch {
    return null
  }
  if (claims.iss !== 'accounts.google.com' && claims.iss !== 'https://accounts.google.com') return null
  if (claims.aud !== clientId) return null
  if (typeof claims.exp !== 'number' || claims.exp * 1000 <= deps.now()) return null
  if (claims.email_verified !== true && claims.email_verified !== 'true') return null
  if (typeof claims.sub !== 'string' || !claims.sub || typeof claims.email !== 'string' || !claims.email) return null
  return { sub: claims.sub, email: claims.email.trim().toLowerCase() }
}
