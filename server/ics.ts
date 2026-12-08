// Calendar feed fetching for POST /api/ics. Never logs the URL or the body.

export const MAX_BYTES = 5 * 1024 * 1024
const MAX_REDIRECTS = 3
export const TIMEOUT_MS = 25_000
/** Sent on every upstream request (Canvas refuses requests with no User-Agent). No personal details. */
export const USER_AGENT = 'Unstuck-Calendar/1.0'

export type FailReason = 'timeout' | 'refused' | 'notfound' | 'upstream' | 'badredirect' | 'badrequest' | 'notcalendar' | 'toolarge'

export type IcsResult = { ok: true; text: string } | { ok: false; status: number; error: string; reason: FailReason }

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

async function readCapped(res: Response, signal: AbortSignal): Promise<string | null> {
  const len = Number(res.headers.get('content-length'))
  if (Number.isFinite(len) && len > MAX_BYTES) return null
  if (!res.body) return ''
  const reader = res.body.getReader()
  const parts: Uint8Array[] = []
  let total = 0
  // A body that stalls must still end at the timeout, even if the stream ignores the abort signal.
  const aborted = new Promise<never>((_res, rej) => {
    if (signal.aborted) rej(new Error('aborted'))
    else signal.addEventListener('abort', () => rej(new Error('aborted')), { once: true })
  })
  aborted.catch(() => {})
  for (;;) {
    const { done, value } = await Promise.race([reader.read(), aborted])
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

const fail = (status: number, error: string, reason: FailReason): IcsResult => ({ ok: false, status, error, reason })
const unreachable = (reason: FailReason): IcsResult => fail(502, 'Calendar unreachable.', reason)

/** Fetches an already validated target: manual redirects (each re-validated), 5 MB cap, 25 s timeout, a User-Agent on every hop. */
export async function fetchCalendar(target: URL, fetchFn: typeof fetch): Promise<IcsResult> {
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, TIMEOUT_MS)
  try {
    let current: URL = target
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await fetchFn(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: { Accept: 'text/calendar, text/plain, */*', 'User-Agent': USER_AGENT },
      })
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location')
        if (!loc || hop === MAX_REDIRECTS) return unreachable('badredirect')
        let next: URL | null = null
        try {
          next = validate(new URL(loc, current).toString())
        } catch {
          next = null
        }
        if (!next) return unreachable('badredirect')
        current = next
        continue
      }
      if (res.status === 401 || res.status === 403) return unreachable('refused')
      if (res.status === 404 || res.status === 410) return unreachable('notfound')
      if (res.status >= 400 && res.status < 500) return unreachable('badrequest')
      if (!res.ok) return unreachable('upstream')
      const text = await readCapped(res, controller.signal)
      if (text === null) return fail(413, 'Calendar file is too large.', 'toolarge')
      if (!text.includes('BEGIN:VCALENDAR')) return fail(422, 'Not a calendar file.', 'notcalendar')
      return { ok: true, text }
    }
    return unreachable('badredirect')
  } catch {
    return unreachable(timedOut ? 'timeout' : 'upstream')
  } finally {
    clearTimeout(timer)
  }
}
