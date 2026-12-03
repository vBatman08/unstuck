// App shell: one centred page, no tab bar or rail. Routes pick a view of MainPage, the Setup page or Privacy.
// First run shows Onboarding; afterwards Setup is one button in the header.
import { useEffect, useRef } from 'react'
import { useRoute, viewForRoute } from './lib/router'
import { useStore } from './store'
import { ToastHost, applyTheme } from './ui'
import { loadDemoFromUrl } from './features/demo/loadFromUrl'
import { Onboarding } from './features/onboarding/Onboarding'
import { ReminderScheduler } from './features/reminders/ReminderScheduler'
import MainPage from './screens/MainPage'
import PrivacyScreen from './screens/PrivacyScreen'
import SetupPage from './screens/SetupPage'

const THEME_FLAG = 'unstuck:theme-v2'

export default function App() {
  const route = useRoute()
  const view = viewForRoute(route)
  const theme = useStore((s) => s.state.settings.theme)
  const onboarded = useStore((s) => s.state.settings.onboarded)
  const act = useStore((s) => s.act)
  const mainRef = useRef<HTMLElement>(null)
  const first = useRef(true)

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
        <ToastHost />
      </>
    )
  }

  return (
    <div className="app-wrap">
      <ReminderScheduler />
      <a className="app-skip" href="#main" onClick={(e) => { e.preventDefault(); mainRef.current?.focus() }}>
        Skip to content
      </a>
      <main id="main" className="app-main" ref={mainRef} tabIndex={-1}>
        {view === 'setup' ? <SetupPage /> : view === 'privacy' ? <PrivacyScreen /> : <MainPage />}
      </main>
      <ToastHost />
    </div>
  )
}
