// App shell: bottom tab bar on phones, left rail from 900px; routes; theme; toast host.
// Screens render inside <main class="app-page"> (max reading width) and should start with <PageHeader>.
import { useEffect, useRef } from 'react'
import { CalendarDays, ListChecks, Settings, Sun } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ComponentType } from 'react'
import { APP_NAME } from './config'
import { navigate, useRoute } from './lib/router'
import type { Route } from './lib/router'
import { useStore } from './store'
import { ToastHost, applyTheme } from './ui'
import { loadDemoFromUrl } from './features/demo/loadFromUrl'
import { Onboarding } from './features/onboarding/Onboarding'
import { ReminderScheduler } from './features/reminders/ReminderScheduler'
import ImportScreen from './screens/ImportScreen'
import PlanScreen from './screens/PlanScreen'
import PrivacyScreen from './screens/PrivacyScreen'
import SettingsScreen from './screens/SettingsScreen'
import TasksScreen from './screens/TasksScreen'
import TodayScreen from './screens/TodayScreen'

const TABS: { route: Route; label: string; Icon: LucideIcon }[] = [
  { route: 'today', label: 'Today', Icon: Sun },
  { route: 'plan', label: 'Plan', Icon: CalendarDays },
  { route: 'tasks', label: 'Tasks', Icon: ListChecks },
  { route: 'settings', label: 'Settings', Icon: Settings },
]

const SCREENS: Record<Route, ComponentType> = {
  today: TodayScreen,
  plan: PlanScreen,
  tasks: TasksScreen,
  settings: SettingsScreen,
  import: ImportScreen,
  privacy: PrivacyScreen,
}

/** Import and Privacy live under Settings, so Settings stays highlighted there. */
const TAB_FOR: Record<Route, Route> = { today: 'today', plan: 'plan', tasks: 'tasks', settings: 'settings', import: 'settings', privacy: 'settings' }

export default function App() {
  const route = useRoute()
  const theme = useStore((s) => s.state.settings.theme)
  const onboarded = useStore((s) => s.state.settings.onboarded)
  const mainRef = useRef<HTMLElement>(null)
  const first = useRef(true)

  useEffect(() => {
    loadDemoFromUrl()
  }, [])

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  // Move focus to the page on navigation so keyboard and screen-reader users start at the top.
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    mainRef.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [route])

  const Screen = SCREENS[route]
  const activeTab = TAB_FOR[route]

  if (!onboarded) {
    return (
      <>
        <Onboarding />
        <ToastHost />
      </>
    )
  }

  return (
    <div className="app-shell">
      <ReminderScheduler />
      <a className="app-skip" href="#main" onClick={(e) => { e.preventDefault(); mainRef.current?.focus() }}>
        Skip to content
      </a>
      <nav className="app-nav" aria-label="Main">
        <div className="app-brand" aria-hidden="true">{APP_NAME}</div>
        <ul className="app-nav-list">
          {TABS.map(({ route: r, label, Icon }) => (
            <li key={r}>
              <a
                className="app-tab"
                href={`#/${r}`}
                aria-current={activeTab === r ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault()
                  navigate(`/${r}`)
                }}
              >
                <Icon aria-hidden="true" />
                <span>{label}</span>
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <main id="main" className="app-main" ref={mainRef} tabIndex={-1}>
        <div className="app-page">
          <Screen />
        </div>
      </main>
      <ToastHost />
    </div>
  )
}
