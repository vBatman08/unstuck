// Local reminders. HONEST LIMITS: there is no push server, so these are plain timers in the page.
// They fire only while the app is open, or recently backgrounded and not yet suspended by the OS.
// iOS only allows notifications for an installed (Home Screen) PWA, and often suspends it quickly.
// Nothing here can wake a closed app. The UI should say so next to the reminder toggles.
import type { ISODateTime, Reminder } from '../types'
import { toDate } from '../engine/time'
import { detectIos, detectStandalone } from './install'

export type NotificationSupport = 'granted' | 'denied' | 'default' | 'unsupported' | 'needs-install'

export function notificationSupport(): NotificationSupport {
  if (typeof window === 'undefined') return 'unsupported'
  if (detectIos() && !detectStandalone()) return 'needs-install'
  if (!('Notification' in window)) return 'unsupported'
  return Notification.permission
}

/** Ask the browser (must be called from a click). Resolves to the resulting support state. */
export async function requestNotificationPermission(): Promise<NotificationSupport> {
  const current = notificationSupport()
  if (current !== 'default') return current
  try {
    await Notification.requestPermission()
  } catch {
    /* older Safari uses a callback form; fall through to re-reading the state */
  }
  return notificationSupport()
}

/**
 * What the reminder toggles and the "Turn on notifications" button call (from a click). In the
 * extension this first asks Chrome for the optional "notifications" permission, then runs the
 * normal flow. On the website it is exactly requestNotificationPermission().
 */
export async function requestReminderPermission(): Promise<NotificationSupport> {
  // Written out (not IS_EXTENSION) so the bundler sees the import() is dead and leaves it out of the website.
  if (import.meta.env.VITE_TARGET === 'extension') {
    try {
      const { extApi } = await import('../ext/browser')
      await extApi()?.requestNotifications()
    } catch {
      /* the normal flow below reports the state */
    }
  }
  return requestNotificationPermission()
}

const MAX_DELAY = 2_147_483_647 // setTimeout limit (~24.8 days)
let timers: number[] = []
// Tags already shown (tag -> the time it was due). Keeps a rebuilt queue from showing one reminder twice
// (e.g. a block's "Starts in 5 minutes." and then "Starts now."). A tag may show again 12 hours later (weekly blocks).
// Kept in sessionStorage (one key) so a page reload does not forget it; memory is the fallback when storage
// is missing, blocked or corrupt.
const fired = new Map<string, number>()
const REPEAT_MS = 12 * 3_600_000
const KEEP_MS = 48 * 3_600_000
const FIRED_KEY = 'unstuck:fired'

function readFired(): Map<string, number> {
  const out = new Map(fired)
  try {
    const raw = sessionStorage.getItem(FIRED_KEY)
    const o: unknown = raw ? JSON.parse(raw) : null
    if (o && typeof o === 'object' && !Array.isArray(o)) {
      for (const [t, at] of Object.entries(o)) if (typeof at === 'number' && Number.isFinite(at)) out.set(t, Math.max(at, out.get(t) ?? -Infinity))
    }
  } catch {
    /* missing, blocked or corrupt: memory only */
  }
  return out
}

function rememberFired(tag: string, atMs: number): void {
  fired.set(tag, atMs)
  const all = readFired()
  all.set(tag, atMs)
  const now = Date.now()
  for (const [t, at] of all) if (now - at > KEEP_MS) all.delete(t)
  for (const t of [...fired.keys()]) if (!all.has(t)) fired.delete(t)
  try {
    sessionStorage.setItem(FIRED_KEY, JSON.stringify(Object.fromEntries(all)))
  } catch {
    /* blocked or full: memory only */
  }
}

function alreadyShown(tag: string, atMs: number): boolean {
  const prev = readFired().get(tag)
  return prev !== undefined && atMs - prev <= REPEAT_MS
}

async function show(r: Reminder): Promise<void> {
  const base = import.meta.env.BASE_URL
  const icon = import.meta.env.VITE_TARGET === 'extension' ? 'icon-128.png' : `${base}icon-192.png`
  const options: NotificationOptions = {
    body: r.body,
    tag: r.tag, // same tag replaces an existing notification, so duplicates collapse
    icon,
    badge: icon,
  }
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    if (reg) {
      await reg.showNotification(r.title, options)
      return
    }
  } catch {
    /* fall back below */
  }
  try {
    new Notification(r.title, options)
  } catch {
    /* some mobile browsers forbid the constructor; nothing else to try */
  }
}

/**
 * Replace all previously scheduled reminders with these. Reminders earlier than `now`'s minute are
 * dropped (the page's own timer already showed them; a rebuilt queue never shows one twice). `now` is whole-minute precision, so it is used only for that check; each timer's delay is
 * measured from the real clock (Date.now()) so reminders fire on time rather than up to 59s late.
 * Returns how many timers were set. Does nothing unless permission is 'granted'.
 */
export function scheduleReminders(reminders: Reminder[], now: ISODateTime): number {
  timers.forEach((t) => window.clearTimeout(t))
  timers = []
  // In the extension the background service worker shows the notifications (see extension/public/background.js).
  if (import.meta.env.VITE_TARGET === 'extension') return 0
  if (notificationSupport() !== 'granted') return 0
  const nowMs = toDate(now).getTime()
  for (const r of reminders) {
    const atMs = toDate(r.at).getTime()
    if (atMs < nowMs) continue
    const delay = Math.max(0, atMs - Date.now())
    if (delay > MAX_DELAY) continue
    timers.push(
      window.setTimeout(() => {
        if (alreadyShown(r.tag, atMs)) return
        rememberFired(r.tag, atMs)
        void show(r)
      }, delay),
    )
  }
  return timers.length
}
