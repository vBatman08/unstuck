// HMAC-SHA256 session tokens: base64url(JSON {sub, exp}) + '.' + base64url(HMAC). exp is in seconds.

const enc = new TextEncoder()
export const SESSION_DAYS = 180

export function b64u(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromB64u(s: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4))
    return Uint8Array.from(bin, (c) => c.charCodeAt(0))
  } catch {
    return null
  }
}

/** Constant-time over the longer length; different lengths never match. */
export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  let diff = a.length ^ b.length
  const n = Math.max(a.length, b.length)
  for (let i = 0; i < n; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0)
  return diff === 0
}

export const safeEqualStrings = (a: string, b: string): boolean => timingSafeEqual(enc.encode(a), enc.encode(b))

async function hmac(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)))
}

export async function signToken(secret: string, sub: string, nowMs: number): Promise<string> {
  const exp = Math.floor(nowMs / 1000) + SESSION_DAYS * 86400
  const body = b64u(enc.encode(JSON.stringify({ sub, exp })))
  return `${body}.${b64u(await hmac(secret, body))}`
}

export async function verifyToken(secret: string, token: string, nowMs: number): Promise<{ sub: string } | null> {
  if (!secret || token.length > 2048) return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [body, sig] = parts as [string, string]
  const given = fromB64u(sig)
  if (!given || !timingSafeEqual(given, await hmac(secret, body))) return null
  const raw = fromB64u(body)
  if (!raw) return null
  try {
    const p = JSON.parse(new TextDecoder().decode(raw)) as { sub?: unknown; exp?: unknown }
    if (typeof p.sub !== 'string' || typeof p.exp !== 'number') return null
    if (p.exp * 1000 <= nowMs) return null
    return { sub: p.sub }
  } catch {
    return null
  }
}
