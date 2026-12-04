/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the Unstuck server's /api (supporter accounts, calendar link checks). Blank: no server. */
  readonly VITE_API_URL?: string
  /** URL of the calendar-feed relay. Defaults to VITE_API_URL + /ics. */
  readonly VITE_RELAY_URL?: string
  /** Public Google OAuth client id. */
  readonly VITE_GOOGLE_CLIENT_ID?: string
  /** Ko-fi page URL. */
  readonly VITE_SUPPORT_URL?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
