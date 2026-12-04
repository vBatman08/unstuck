export const APP_NAME = 'Unstuck'
/** Contact address for feedback. The UI hides it while empty. */
export const CONTACT_EMAIL = ''

/**
 * Where the small server lives (supporter accounts and calendar link checks). Blank means the app is
 * exactly the account-free app: no sign-in is shown. Dev uses the Vite middleware at /api.
 * Build with VITE_API_URL set (see .env.production) once the server exists.
 */
export const API_BASE: string = import.meta.env.VITE_API_URL ?? (import.meta.env.DEV ? '/api' : '')

/** Where calendar links are fetched through. Blank means no relay (GitHub Pages alone). */
export const RELAY_URL: string = import.meta.env.VITE_RELAY_URL ?? (API_BASE !== '' ? API_BASE + '/ics' : '')

/** Public Google OAuth client id for "Sign in with Google". Not a secret. */
export const GOOGLE_CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''

/** Ko-fi donation link. The UI hides every support link while this is empty. */
export const SUPPORT_URL: string = import.meta.env.VITE_SUPPORT_URL ?? ''
