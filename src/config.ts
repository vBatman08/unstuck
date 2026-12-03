export const APP_NAME = 'Unstuck'
/** Donation link. The UI hides every support link while this is empty. */
export const SUPPORT_URL = ''
/** Contact address for feedback. The UI hides it while empty. */
export const CONTACT_EMAIL = ''

/**
 * Where calendar links are fetched through. GitHub Pages is static and has no relay, so there the
 * app asks for the .ics file instead. On Cloudflare Pages build with VITE_RELAY_URL=/api/ics.
 * Dev uses the Vite middleware at /api/ics. An empty string means no relay.
 */
export const RELAY_URL: string = import.meta.env.VITE_RELAY_URL ?? (import.meta.env.DEV ? '/api/ics' : '')
