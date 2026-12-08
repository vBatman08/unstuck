// Fetch a calendar feed through the optional relay (RELAY_URL) (browsers cannot read most feeds directly).
// The secret link goes in a POST body, never in a query string.

import { API_BASE, RELAY_URL } from '../config'
import { fmtClock } from '../engine/time'
import { authHeaders } from './account'

const FALLBACK = 'You can also download the .ics file from your calendar and upload it instead.'

/** True when this build has a relay to fetch calendar links through. */
export function relayAvailable(): boolean {
  return RELAY_URL !== ''
}

/** True when the relay is on our own server (same host as the API), so the device id and sign-in may be sent to it. */
export function relayIsOwnServer(): boolean {
  return API_BASE !== '' && RELAY_URL.startsWith(API_BASE + '/')
}

/** Local clock time of the next UTC midnight, when the relay's daily counts start over. */
export function nextUtcMidnightClock(now: Date = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1))
  return fmtClock(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)
}

export type LimitScope = 'device' | 'network' | 'account'

/** The relay's daily limit for checks from a link was reached (HTTP 429). Carries the limit and who it counted. */
export class FeedLimitError extends Error {
  limit: number
  scope: LimitScope
  constructor(limit: number, scope: LimitScope = 'device') {
    super(limitMessage(limit, scope, nextUtcMidnightClock()))
    this.name = 'FeedLimitError'
    this.limit = limit
    this.scope = scope
  }
}

/** The plain line shown when a daily limit is used up (without the supporters sentence). */
export function limitMessage(limit: number, scope: LimitScope, time: string): string {
  if (scope === 'account') return `That was today's ${limit} checks. More at ${time}.`
  if (scope === 'network') return `This network has used today's free checks from a link. More at ${time}. You can still upload the file.`
  return `That was today's ${limit} free checks from a link. More at ${time}. You can still upload the file.`
}

/** Too many calendar links failed today (HTTP 429 with scope "failed"). Not a daily-check limit: free checks are not used up. */
export class FailedTriesError extends Error {
  constructor() {
    super("Too many calendar links didn't work today. Try again tomorrow, or upload the file.")
    this.name = 'FailedTriesError'
  }
}

async function limitFrom(res: Response): Promise<{ limit: number; scope: LimitScope | 'failed' }> {
  let limit = 3
  let scope: LimitScope | 'failed' = 'device'
  try {
    const body: unknown = await res.json()
    if (typeof body === 'object' && body !== null) {
      const o = body as Record<string, unknown>
      if (typeof o.limit === 'number' && Number.isFinite(o.limit) && o.limit > 0) limit = o.limit
      if (o.scope === 'device' || o.scope === 'network' || o.scope === 'account' || o.scope === 'failed') scope = o.scope
    }
  } catch {
    // no readable body: fall back to the free limit
  }
  return { limit, scope }
}

export const DEVICE_KEY = 'unstuck:device'

interface DeviceStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function browserStorage(): DeviceStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

const ID_SHAPE = /^[A-Za-z0-9_-]{8,64}$/

/** The random id for this device, made the first time a link is fetched. Null when storage is unavailable. */
export function deviceId(storage: DeviceStorage | null = browserStorage(), makeId: () => string = () => crypto.randomUUID()): string | null {
  try {
    if (!storage) return null
    const saved = storage.getItem(DEVICE_KEY)
    if (saved && ID_SHAPE.test(saved)) return saved
    const id = makeId()
    storage.setItem(DEVICE_KEY, id)
    return id
  } catch {
    return null
  }
}

/** Forget the device id (part of "Erase everything"). */
export function forgetDeviceId(storage: DeviceStorage | null = browserStorage()): void {
  try {
    storage?.removeItem(DEVICE_KEY)
  } catch {
    // storage blocked: nothing to forget
  }
}

/** Trims spaces, quotes and angle brackets that come along when a link is pasted. */
export function cleanLink(url: string): string {
  return url.trim().replace(/^[\s"'“”‘’<]+|[\s"'“”‘’>]+$/g, '')
}

type RelayReason = 'timeout' | 'refused' | 'notfound' | 'upstream' | 'badredirect' | 'badrequest' | 'notcalendar' | 'toolarge'

async function reasonFrom(res: Response): Promise<RelayReason | null> {
  try {
    const body: unknown = await res.json()
    const r = typeof body === 'object' && body !== null ? (body as Record<string, unknown>).reason : null
    return r === 'timeout' || r === 'refused' || r === 'notfound' || r === 'upstream' || r === 'badredirect' || r === 'badrequest' || r === 'notcalendar' || r === 'toolarge' ? r : null
  } catch {
    return null
  }
}

/** One automatic retry after a timeout or an upstream failure (never for automatic checks: pass retry false), then the error goes up. */
export async function fetchFeed(url: string, opts: { retry?: boolean } = {}): Promise<string> {
  try {
    return await fetchFeedOnce(url)
  } catch (e) {
    if (opts.retry !== false && e instanceof RelayFailure && (e.reason === 'timeout' || e.reason === 'upstream')) return fetchFeedOnce(url)
    throw e
  }
}

class RelayFailure extends Error {
  reason: RelayReason | null
  constructor(message: string, reason: RelayReason | null) {
    super(message)
    this.name = 'RelayFailure'
    this.reason = reason
  }
}

async function fetchFeedOnce(url: string): Promise<string> {
  if (!relayAvailable()) {
    throw new Error('Calendar links can\'t be fetched here. Open the link in your browser to download the .ics file, then upload that file instead.')
  }
  let link = cleanLink(url)
  if (/^webcal:\/\//i.test(link)) link = 'https://' + link.slice('webcal://'.length)
  let parsed: URL
  try {
    parsed = new URL(link)
  } catch {
    throw new Error(`That doesn't look like a calendar link. Copy the full link and paste it again. ${FALLBACK}`)
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`The link has to start with https:// or webcal://. ${FALLBACK}`)
  }

  let res: Response
  try {
    const own = relayIsOwnServer()
    const id = own ? deviceId() : null
    res = await fetch(RELAY_URL, {
      method: 'POST',
      // The sign-in token goes only to our own server, never to a relay on another host.
      headers: {
        'Content-Type': 'application/json',
        ...(id ? { 'X-Unstuck-Device': id } : {}),
        ...(own ? authHeaders() : {}),
      },
      body: JSON.stringify({ url: link }),
      cache: 'no-store',
      credentials: 'omit',
    })
  } catch {
    throw new Error(`Couldn't reach the calendar. Check your internet connection and try again. ${FALLBACK}`)
  }

  if (!res.ok) {
    if (res.status === 429) {
      const { limit, scope } = await limitFrom(res)
      if (scope === 'failed') throw new FailedTriesError()
      throw new FeedLimitError(limit, scope)
    }
    if (res.status === 400) {
      throw new Error(`That link doesn't look right. Copy the full calendar link again and paste it. ${FALLBACK}`)
    }
    const reason = await reasonFrom(res)
    if (reason === 'timeout') throw new RelayFailure(`Canvas took too long to answer. Try again in a minute. ${FALLBACK}`, reason)
    // Canvas answers 400 to a feed link it no longer knows (seen on real school hosts).
    if (reason === 'refused' || reason === 'notfound' || reason === 'badrequest') {
      throw new RelayFailure(`Canvas refused that link. It may have been reset. Copy the calendar feed link again. ${FALLBACK}`, reason)
    }
    if (res.status === 422) {
      throw new Error(`That link didn't give us a calendar file. Check that you copied the calendar feed link, not the page address. ${FALLBACK}`)
    }
    if (res.status === 413) {
      throw new Error(`That calendar file is too big to load from a link. ${FALLBACK}`)
    }
    throw new RelayFailure(`The calendar didn't respond. The link may have expired or been reset. ${FALLBACK}`, reason)
  }

  const text = await res.text()
  if (!text.includes('BEGIN:VCALENDAR')) {
    throw new Error(`That link didn't give us a calendar file. ${FALLBACK}`)
  }
  return text
}
