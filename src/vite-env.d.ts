/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL of the calendar-feed relay. Leave unset when hosting without one (GitHub Pages). */
  readonly VITE_RELAY_URL?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
