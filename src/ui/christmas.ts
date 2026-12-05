// Christmas theme choice (1 to 31 December 2026). Pure: no DOM, no clock.
//   effectiveTheme(settings, today, prefersDark) is the theme to apply: the person's own theme, or
//   'christmas' / 'christmas-dark' while the season is on. It is never written to settings.theme.
import type { Settings } from '../types'

export const CHRISTMAS_FROM = '2026-12-01'
export const CHRISTMAS_UNTIL = '2026-12-31'

const DARK_BASES = ['dark', 'dusk', 'forest']

/** True when today (YYYY-MM-DD, or an ISO date-time) is inside the season. */
export function christmasAvailable(today: string): boolean {
  const d = today.slice(0, 10)
  return d >= CHRISTMAS_FROM && d <= CHRISTMAS_UNTIL
}

export function isChristmasTheme(theme: string): boolean {
  return theme === 'christmas' || theme === 'christmas-dark'
}

export function effectiveTheme(
  settings: Pick<Settings, 'theme' | 'christmasOff'>,
  today: string,
  prefersDark: boolean,
): string {
  const { theme } = settings
  if (!christmasAvailable(today) || settings.christmasOff === true || theme === 'high-contrast') return theme
  const dark = theme === 'auto' ? prefersDark : DARK_BASES.includes(theme)
  return dark ? 'christmas-dark' : 'christmas'
}
