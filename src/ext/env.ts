// Build-time switches for the browser extension. Tiny on purpose: the website imports this file too.
// IS_EXTENSION is a compile-time constant (vite.ext.config.ts defines VITE_TARGET), so everything
// guarded by it is dropped from the website bundle.

export const IS_EXTENSION: boolean = import.meta.env.VITE_TARGET === 'extension'

/** The Unstuck website, with a trailing slash. Blank when not configured. */
export const SITE_URL: string = withTrailingSlash(import.meta.env.VITE_SITE_URL ?? '')

function withTrailingSlash(url: string): string {
  return url === '' || url.endsWith('/') ? url : url + '/'
}
