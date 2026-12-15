// Route /setup (also /settings and /import): Settings and Import behind one page.
// A short list of collapsible sections, one line each when closed. Which one is open comes from the route:
// /import or ?s=import opens Import; ?s=<id> opens that section; otherwise all are closed.
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ImportSection } from '../features/import/ImportSection'
import { WeeklyBlocksEditor } from '../features/blocks/WeeklyBlocksEditor'
import { CourseManager } from '../features/courses/CourseManager'
import { AboutCard, APP_VERSION } from '../features/settings/AboutCard'
import { DueRuleCard } from '../features/settings/DueRuleCard'
import { dueRuleSummary, importSummary, macSummary, supportSummary } from '../features/settings/setupSummaries'
import { MacAppCard } from '../features/settings/MacAppCard'
import { showMacApp } from '../features/settings/macApp'
import { useSyncStatus } from '../lib/plansync/usePlanSync'
import { LookCard } from '../features/settings/LookCard'
import { RemindersCard } from '../features/settings/RemindersCard'
import { SupportCard } from '../features/settings/SupportCard'
import '../features/import/import.css'
import '../features/settings/settings.css'
import { isSupporter, useAccount } from '../lib/account'
import { dateOf, nowLocal } from '../engine/time'
import { navigate, useRoute, useRouteQuery } from '../lib/router'
import { useSync } from '../features/sync/syncStore'
import { useStore } from '../store'
import { Button, Card, Disclosure, SectionHeader, THEMES, Text, isChristmasTheme, useEffectiveTheme } from '../ui'

type SectionId = 'blocks' | 'classes' | 'import' | 'reminders' | 'duerule' | 'look' | 'support' | 'mac' | 'about'
const IDS: SectionId[] = ['blocks', 'classes', 'import', 'reminders', 'duerule', 'look', 'support', 'mac', 'about']
// Friendly aliases for ?s=
const ALIAS: Record<string, SectionId> = { study: 'blocks', times: 'blocks', courses: 'classes', due: 'duerule', 'due-date': 'duerule', privacy: 'about', 'mac-app': 'mac' }

function wanted(route: string, s: string | null): SectionId | null {
  if (s) {
    const id = ALIAS[s] ?? (IDS as string[]).find((x) => x === s)
    if (id) return id as SectionId
  }
  return route === 'import' ? 'import' : null
}

function Summary({ title, state, unset, first }: { title: string; state: string; unset?: boolean; first?: boolean }) {
  return (
    <span className="setup-sum">
      <span className="setup-title">{title}</span>
      {unset ? (
        <>
          <span className="u-sr-only">, </span>
          {first ? <span className="setup-start" aria-hidden="true">Start here</span> : null}
          <span className="setup-state setup-state--unset">{state}</span>
          {first ? <span className="u-sr-only">, start here</span> : null}
        </>
      ) : (
        <span className="setup-state">{state}</span>
      )}
    </span>
  )
}

interface Section { id: SectionId; title: string; state: string; body: ReactNode; unset?: boolean }
const GROUPS: { title: string; hint?: string; ids: SectionId[] }[] = [
  { title: 'Core', hint: 'These make the plan work', ids: ['blocks', 'classes', 'import'] },
  { title: 'Preferences', ids: ['reminders', 'duerule'] },
  { title: 'Extras', ids: ['look', 'support', 'mac', 'about'] },
]

export default function SetupPage() {
  const route: string = useRoute()
  const query = useRouteQuery()
  const target = wanted(route, query.get('s'))
  const [open, setOpen] = useState<Record<string, boolean>>(() => (target ? { [target]: true } : {}))
  useEffect(() => {
    if (target) setOpen((o) => (o[target] ? o : { ...o, [target]: true }))
  }, [target])

  const settings = useStore((s) => s.state.settings)
  const weekly = useStore((s) => s.state.weeklyBlocks)
  const courses = useStore((s) => s.state.courses)
  const feeds = useStore((s) => s.state.feeds)
  const tasks = useStore((s) => s.state.tasks)
  const busy = useStore((s) => s.state.busy)
  const canvasConnected = useSync((s) => s.session !== null)

  const showing = useEffectiveTheme()
  const themeName = isChristmasTheme(showing) ? 'Christmas' : (THEMES.find((t) => t.id === settings.theme)?.name ?? 'Light')
  const remindersOn = settings.reminders.blockStart || settings.reminders.fallingBehind
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

  const imp = importSummary(feeds.length, tasks.filter((t) => t.source.type === 'canvas').length, busy.length, tasks.length, canvasConnected)
  const account = useAccount((s) => s.account)
  const supporterNow = isSupporter(account, dateOf(nowLocal()))
  const syncStatus = useSyncStatus()
  const showMac = showMacApp(account?.owner === true)

  const sections: Section[] = [
    {
      id: 'blocks',
      title: 'Study times',
      state: weekly.length > 0 ? n(weekly.length, 'block', 'blocks') + ' a week' : 'none yet',
      unset: weekly.length === 0,
      body: (
        <div className="setup-body">
          <Text variant="small" muted>
            The hours you can usually study, Monday first. You can change any single day later.
          </Text>
          <WeeklyBlocksEditor showFreePeriodSwitch />
        </div>
      ),
    },
    { id: 'classes', title: 'Classes', state: courses.length > 0 ? n(courses.length, 'class', 'classes') : 'none yet', unset: courses.length === 0, body: <CourseManager /> },
    {
      id: 'import',
      title: 'Import',
      state: imp.text,
      unset: !imp.set && !imp.unused,
      body: <ImportSection />,
    },
    { id: 'reminders', title: 'Reminders', state: remindersOn ? 'on' : 'off', body: <RemindersCard /> },
    { id: 'duerule', title: 'Due-date rule', state: dueRuleSummary(settings.earlyDueRule), body: <DueRuleCard /> },
    { id: 'look', title: 'Look', state: themeName, body: <LookCard /> },
    { id: 'support', title: 'Support this', state: supportSummary(account?.supporterUntil ?? null, account !== null, supporterNow, account?.owner === true), body: <SupportCard /> },
    ...(showMac ? [{ id: 'mac' as const, title: 'Mac app', state: macSummary(syncStatus.on, syncStatus.phase), body: <MacAppCard /> }] : []),
    {
      id: 'about',
      title: 'About and privacy',
      state: `version ${APP_VERSION}`,
      body: <AboutCard />,
    },
  ]

  const firstUnset = sections.find((x) => x.unset)?.id

  return (
    <div className="setup">
      <div className="setup-head">
        <h1 className="set-h1">Setup</h1>
        <Button onClick={() => navigate('/today')}>Done</Button>
      </div>
      {GROUPS.map((g) => (
        <section className="setup-group" key={g.title}>
          <SectionHeader title={g.title} subtitle={g.hint} />
          <Card>
            <div className="setup-list">
              {g.ids.map((id) => {
                const s = sections.find((x) => x.id === id)
                if (!s) return null
                const first = g.title === 'Core' && s.unset === true && firstUnset === id
                return (
                  <div className={s.unset ? 'setup-item setup-item--unset' : 'setup-item'} key={s.id} id={`setup-${s.id}`}>
                    <Disclosure
                      summary={<Summary title={s.title} state={s.state} unset={s.unset} first={first} />}
                      open={!!open[s.id]}
                      onToggle={(on) => setOpen((o) => ({ ...o, [s.id]: on }))}
                    >
                      {s.body}
                    </Disclosure>
                  </div>
                )
              })}
            </div>
          </Card>
        </section>
      ))}
      <Text variant="small" muted>
        <a className="set-back" href="#/history">Backups are under History &amp; backup.</a>
      </Text>
    </div>
  )
}
