// Calendar feed fetching for POST /api/ics. Never logs the URL or the body.

const MAX_BYTES = 2 * 1024 * 1024
const MAX_REDIRECTS = 3
const TIMEOUT_MS = 10_000

export type IcsResult = { ok: true; text: string } | { ok: false; status: number; error: string }

/** Returns a parsed URL if it is an acceptable public https target, else null. */
export function validate(raw: string): URL | null {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  if (u.protocol !== 'https:') return null
  if (u.username || u.password) return null
  if (u.port && u.port !== '443') return null
  const h = u.hostname.toLowerCase().replace(/\.$/, '')
  if (!h || h.includes(':') || h.startsWith('[')) return null // IPv6 literal
  if (/^[0-9.]+$/.test(h) || /^0x[0-9a-f]+$/i.test(h)) return null // IPv4 literal in any form
  if (!h.includes('.')) return null
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return null
  if (!/^[a-z0-9.-]+$/.test(h)) return null
  return u
}

async function readCapped(res: Response): Promise<string | null> {
  const len = Number(res.headers.get('content-length'))
  if (Number.isFinite(len) && len > MAX_BYTES) return null
  if (!res.body) return ''
  const reader = res.body.getReader()
  const parts: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_BYTES) {
      await reader.cancel()
      return null
    }
    parts.push(value)
  }
  const all = new Uint8Array(total)
  let off = 0
  for (const p of parts) {
    all.set(p, off)
    off += p.byteLength
  }
  return new TextDecoder('utf-8').decode(all)
}

const fail = (status: number, error: string): IcsResult => ({ ok: false, status, error })

/** Fetches an already validated target: manual redirects (each re-validated), 2 MB cap, 10 s timeout. */
export async function fetchCalendar(target: URL, fetchFn: typeof fetch): Promise<IcsResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    let current: URL = target
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetchFn(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: { Accept: 'text/calendar, text/plain, */*' },
      })
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location')
        if (!loc || hop === MAX_REDIRECTS) return fail(502, 'Calendar unreachable.')
        let next: URL | null = null
        try {
          next = validate(new URL(loc, current).toString())
        } catch {
          next = null
        }
        if (!next) return fail(502, 'Calendar unreachable.')
        current = next
        continue
      }
      if (!res.ok) return fail(502, 'Calendar unreachable.')
      const text = await readCapped(res)
      if (text === null) return fail(413, 'Calendar file is too large.')
      if (!text.includes('BEGIN:VCALENDAR')) return fail(422, 'Not a calendar file.')
      return { ok: true, text }
    }
    return fail(502, 'Calendar unreachable.')
  } catch {
    return fail(502, 'Calendar unreachable.')
  } finally {
    clearTimeout(timer)
  }
}
