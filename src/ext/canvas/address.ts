// Turn what a student types ("school.instructure.com", "canvas.school.edu", a pasted Canvas page URL)
// into the one thing the extension needs: the site's origin. Pure.

export type CanvasAddress = { ok: true; origin: string } | { ok: false; error: string }

const BAD_SCHEME = /^(javascript|data|mailto|file|blob|tel|ftp|chrome|chrome-extension|about):/i
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/

/** Only `localhost:5175` (the dev Canvas mock) is allowed without https, and only in development builds. */
const DEV_HOST = 'localhost:5175'

export function normalizeCanvasAddress(input: string, opts: { dev?: boolean } = {}): CanvasAddress {
  const dev = opts.dev ?? import.meta.env.DEV
  const raw = input.trim()
  if (raw === '') return { ok: false, error: 'Type the address of your school\'s Canvas, like school.instructure.com.' }
  if (BAD_SCHEME.test(raw)) return { ok: false, error: 'That doesn\'t look like a web address. Use something like school.instructure.com.' }
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(raw)?.[1]?.toLowerCase()
  if (scheme !== undefined && scheme !== 'http' && scheme !== 'https') {
    return { ok: false, error: 'That doesn\'t look like a web address. Use something like school.instructure.com.' }
  }
  let url: URL
  try {
    url = new URL(scheme ? raw : `https://${raw}`)
  } catch {
    return { ok: false, error: 'That doesn\'t look like a web address. Use something like school.instructure.com.' }
  }
  const host = url.hostname.toLowerCase()
  if (dev && url.host.toLowerCase() === DEV_HOST) return { ok: true, origin: `http://${DEV_HOST}` }
  if (host === 'localhost' || host.endsWith('.localhost')) return { ok: false, error: 'Use the address your school gives you for Canvas, not a local address.' }
  if (IPV4.test(host) || host.startsWith('[') || host.includes(':')) return { ok: false, error: 'Use your school\'s Canvas name (like school.instructure.com), not a number address.' }
  if (!host.includes('.') || host.startsWith('.') || host.endsWith('.')) return { ok: false, error: 'That address needs a dot in it, like school.instructure.com.' }
  return { ok: true, origin: `https://${url.host.toLowerCase()}` }
}
