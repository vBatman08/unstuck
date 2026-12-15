// App shell: one centred page, no tab bar or rail. Routes pick a view of MainPage, the Setup page or Privacy.
// First run shows Onboarding; afterwards Setup is one button in the header.
import { Suspense, lazy, useEffect, useRef } from 'react'
import { accountsAvailable, isSupporter, useAccount } from './lib/account'
import { usePlanSync } from './lib/plansync/usePlanSync'
import { useRoute, viewForRoute } from './lib/router'
import { useNow, useStore } from './store'
import { dateOf } from './engine/time'
import { Christmas, THEMES, ToastHost, applyTheme, useEffectiveTheme } from './ui'
import { loadDemoFromUrl } from './features/demo/loadFromUrl'
import { Onboarding } from './features/onboarding/Onboarding'
import { ReminderScheduler } from './features/reminders/ReminderScheduler'
import MainPage from './screens/MainPage'
import PrivacyScreen from './screens/PrivacyScreen'
import SetupPage from './screens/SetupPage'

const THEME_FLAG = 'unstuck:theme-v2'

// The build-time test is written out here (not through IS_EXTENSION) so the bundler drops the import() and
// does not emit an unused chunk into the website build.
// Extension only: takes the plan or sign-in the website script hands over. Loaded lazily so the website build never includes it.
const ExtBridge = import.meta.env.VITE_TARGET === 'extension' ? lazy(() => import('./ext/bridge/ExtBridge')) : null
const bridge = ExtBridge ? (
  <Suspense fallback={null}>
    <ExtBridge />
  </Suspense>
) : null

export default function App() {
  const route = useRoute()
  const view = viewForRoute(route)
  const theme = useEffectiveTheme()
  const onboarded = useStore((s) => s.state.settings.onboarded)
  const act = useStore((s) => s.act)
  const mainRef = useRef<HTMLElement>(null)
  const first = useRef(true)
  usePlanSync()

  useEffect(() => {
    loadDemoFromUrl()
  }, [])

  // One-time: light is now the default look, so "auto" moves to "light". "Match my device" stays selectable.
  useEffect(() => {
    let seen = false
    try {
      seen = localStorage.getItem(THEME_FLAG) !== null
      if (!seen) localStorage.setItem(THEME_FLAG, '1')
    } catch {
      seen = true // storage blocked: never override the person's choice
    }
    if (!seen && useStore.getState().state.settings.theme === 'auto') act.updateSettings({ theme: 'light' })
  }, [act])

  // On start, quietly check the saved session once (network trouble never signs anyone out).
  useEffect(() => {
    if (accountsAvailable() && useAccount.getState().account) void useAccount.getState().refresh()
  }, [])

  // settings.supporter is only a cached copy of the account's status. With no account this also
  // retires anyone who used the old honour-system switch.
  const account = useAccount((s) => s.account)
  const today = dateOf(useNow())
  const cachedSupporter = useStore((s) => s.state.settings.supporter)
  useEffect(() => {
    const now = isSupporter(account, today)
    if (now === cachedSupporter) return
    if (now) {
      act.updateSettings({ supporter: true })
      return
    }
    const themeId = useStore.getState().state.settings.theme
    const lockedTheme = THEMES.find((t) => t.id === themeId)?.supporter
    act.updateSettings({ supporter: false, sounds: false, ...(lockedTheme ? { theme: 'light' } : {}) })
  }, [account, today, cachedSupporter, act])

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  // Move focus to the page on navigation so keyboard and screen-reader users start at the top.
  // Switching between the three views of the main page is not a new page, so it keeps the scroll spot.
  const prevView = useRef(view)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const mainViews = ['schedule', 'tasks', 'history']
    const within = mainViews.includes(prevView.current) && mainViews.includes(view)
    prevView.current = view
    mainRef.current?.focus({ preventScroll: true })
    if (!within) window.scrollTo(0, 0)
  }, [route, view])

  if (!onboarded) {
    return (
      <>
        <Onboarding />
        {bridge}
        <ToastHost />
      </>
    )
  }

  return (
    <div className="app-wrap">
      <Christmas />
      <ReminderScheduler />
      <a className="app-skip" href="#main" onClick={(e) => { e.preventDefault(); mainRef.current?.focus() }}>
        Skip to content
      </a>
      <main id="main" className="app-main" ref={mainRef} tabIndex={-1}>
        {view === 'setup' ? <SetupPage /> : view === 'privacy' ? <PrivacyScreen /> : <MainPage />}
      </main>
      {bridge}
      <ToastHost />
    </div>
  )
}
