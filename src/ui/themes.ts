// Theme registry and the function that applies a theme to <html>.
// Usage: THEMES.filter(t => !t.supporter) are the free ones; applyTheme(id) sets data-theme.
// Supporter themes are cosmetic and only offered to supporter accounts (the Look card gates them).
export interface ThemeInfo {
  id: string
  name: string
  supporter: boolean
}

export const THEMES: { id: string; name: string; supporter: boolean }[] = [
  { id: 'auto', name: 'Match my device', supporter: false },
  { id: 'light', name: 'Light', supporter: false },
  { id: 'dark', name: 'Dark', supporter: false },
  { id: 'dusk', name: 'Dusk', supporter: true },
  { id: 'forest', name: 'Forest', supporter: true },
  { id: 'paper', name: 'Paper', supporter: true },
  { id: 'high-contrast', name: 'High contrast', supporter: true },
]

const LIGHT_META = '#f5f4ef'
const DARK_META = '#141417'

/** Set data-theme on <html> and keep the browser UI colour (theme-color) in step. */
export function applyTheme(id: string): void {
  if (typeof document === 'undefined') return
  // 'christmas' and 'christmas-dark' are seasonal, applied on top of the person's theme (see christmas.ts).
  const theme = THEMES.some((t) => t.id === id) || id === 'christmas' || id === 'christmas-dark' ? id : 'light'
  const root = document.documentElement
  root.setAttribute('data-theme', theme)
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
  if (theme === 'auto') {
    metas.forEach((m) => {
      const dark = (m.getAttribute('media') ?? '').includes('dark')
      m.content = dark ? DARK_META : LIGHT_META
    })
    return
  }
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim()
  if (bg) metas.forEach((m) => (m.content = bg))
}
