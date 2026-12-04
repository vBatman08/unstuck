// Read Canvas with the browser's own login: who is signed in, and the upcoming planner items.
// fetch is injectable for tests. Never logs addresses, bodies or tokens.
import { addDays, dateOf, fromDate, toDate } from '../../engine/time'

/** Canvas answered "not signed in" (401, or a redirect to its login page). */
export class NotSignedInError extends Error {
  constructor() {
    super("You're not signed in to Canvas in this browser.")
    this.name = 'NotSignedInError'
  }
}
/** The address answered, but not like Canvas (wrong content, wrong site, refused). */
export class NotCanvasError extends Error {
  constructor() {
    super("That address didn't answer like Canvas.")
    this.name = 'NotCanvasError'
  }
}
/** No answer: offline, blocked, a server error, or no reply within 15 seconds. */
export class CanvasNetworkError extends Error {
  timedOut: boolean
  constructor(timedOut = false) {
    super(timedOut ? 'Canvas took too long to answer.' : "Couldn't reach Canvas.")
    this.name = 'CanvasNetworkError'
    this.timedOut = timedOut
  }
}

export const TIMEOUT_MS = 15_000
export const MAX_PAGES = 10
export const DAYS_AHEAD = 120

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>
export interface ApiOpts {
  fetch?: FetchFn
  timeoutMs?: number
}

const defaultFetch: FetchFn = (input, init) => fetch(input, init)

async function getJson(url: string, opts: ApiOpts): Promise<{ body: unknown; res: Response }> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? TIMEOUT_MS)
  let res: Response
  let text: string
  try {
    res = await (opts.fetch ?? defaultFetch)(url, { credentials: 'include', headers: { Accept: 'application/json' }, redirect: 'manual', signal: ctl.signal })
    if (res.type === 'opaqueredirect') throw new NotSignedInError()
    if (res.status === 401) throw new NotSignedInError()
    if (res.status >= 500) throw new CanvasNetworkError()
    if (!res.ok) throw new NotCanvasError()
    if (!/json/i.test(res.headers.get('content-type') ?? '')) throw new NotCanvasError()
    text = await res.text()
  } catch (e) {
    if (e instanceof NotSignedInError || e instanceof NotCanvasError || e instanceof CanvasNetworkError) throw e
    throw new CanvasNetworkError(ctl.signal.aborted)
  } finally {
    clearTimeout(timer)
  }
  try {
    return { body: JSON.parse(text.replace(/^\s*while\s*\(\s*1\s*\)\s*;?/, '')), res }
  } catch {
    throw new NotCanvasError()
  }
}

/** The next page's address from a Link header, resolved against the page it came from; null if none. */
export function nextLink(header: string | null, base: string): string | null {
  if (!header) return null
  for (const m of header.matchAll(/<([^>]*)>([^<]*)/g)) {
    if (!/;\s*rel\s*=\s*"?[^";,]*\bnext\b/i.test(m[2])) continue
    try {
      return new URL(m[1].trim(), base).href
    } catch {
      return null
    }
  }
  return null
}

export interface SelfInfo {
  /** The person's first name, when Canvas gives one. */
  firstName?: string
}

/** GET /api/v1/users/self. Throws NotSignedInError, NotCanvasError or CanvasNetworkError. */
export async function fetchSelf(origin: string, opts: ApiOpts = {}): Promise<SelfInfo> {
  const { body } = await getJson(`${origin}/api/v1/users/self`, opts)
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new NotCanvasError()
  const o = body as Record<string, unknown>
  if (typeof o.id !== 'number' && typeof o.id !== 'string') throw new NotCanvasError()
  const str = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined)
  const firstName = str(o.first_name) ?? str(o.short_name)?.split(/\s+/)[0] ?? str(o.name)?.split(/\s+/)[0]
  return firstName ? { firstName } : {}
}

/** Planner items due from the start of today to 120 days ahead, all pages joined (raw, unchecked JSON). */
export async function fetchPlannerItems(origin: string, opts: ApiOpts & { now?: Date } = {}): Promise<unknown[]> {
  const today = dateOf(fromDate(opts.now ?? new Date()))
  const params = new URLSearchParams({
    start_date: toDate(today).toISOString(),
    end_date: toDate(addDays(today, DAYS_AHEAD)).toISOString(),
    per_page: '100',
    filter: 'incomplete_items',
  })
  let url: string | null = `${origin}/api/v1/planner/items?${params.toString()}`
  const items: unknown[] = []
  for (let page = 0; url !== null && page < MAX_PAGES; page++) {
    const { body, res } = await getJson(url, opts)
    if (!Array.isArray(body)) throw new NotCanvasError()
    items.push(...body)
    const next = nextLink(res.headers.get('link'), url)
    if (next !== null && new URL(next).origin !== origin) throw new NotCanvasError()
    url = next
  }
  return items
}
