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
import { LookCard } from '../features/settings/LookCard'
import { RemindersCard } from '../features/settings/RemindersCard'
import { SupportCard } from '../features/settings/SupportCard'
import '../features/import/import.css'
import '../features/settings/settings.css'
import { navigate, useRoute, useRouteQuery } from '../lib/router'
import { useStore } from '../store'
import { Button, Card, Disclosure, THEMES, Text } from '../ui'

type SectionId = 'blocks' | 'classes' | 'import' | 'reminders' | 'duerule' | 'look' | 'support' | 'about'
const IDS: SectionId[] = ['blocks', 'classes', 'import', 'reminders', 'duerule', 'look', 'support', 'about']
// Friendly aliases for ?s=
const ALIAS: Record<string, SectionId> = { study: 'blocks', times: 'blocks', courses: 'classes', due: 'duerule', 'due-date': 'duerule', privacy: 'about' }

function wanted(route: string, s: string | null): SectionId | null {
  if (s) {
    const id = ALIAS[s] ?? (IDS as string[]).find((x) => x === s)
    if (id) return id as SectionId
  }
  return route === 'import' ? 'import' : null
}

function Summary({ title, state }: { title: string; state: string }) {
  return (
    <span className="setup-sum">
      <span className="setup-title">{title}</span>
      <span className="setup-state">{state}</span>
    </span>
  )
}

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

  const themeName = THEMES.find((t) => t.id === settings.theme)?.name ?? 'Light'
  const remindersOn = settings.reminders.blockStart || settings.reminders.fallingBehind
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

  const sections: { id: SectionId; title: string; state: string; body: ReactNode }[] = [
    {
      id: 'blocks',
      title: 'Study times',
      state: weekly.length > 0 ? n(weekly.length, 'block', 'blocks') + ' a week' : 'none yet',
      body: (
        <div className="setup-body">
          <Text variant="small" muted>
            The hours you can usually study, Monday first. You can change any single day later.
          </Text>
          <WeeklyBlocksEditor />
        </div>
      ),
    },
    { id: 'classes', title: 'Classes', state: courses.length > 0 ? n(courses.length, 'class', 'classes') : 'none yet', body: <CourseManager /> },
    {
      id: 'import',
      title: 'Import',
      state: feeds.length > 0 ? `${n(feeds.length, 'saved link', 'saved links')}` : 'Canvas and busy times',
      body: <ImportSection />,
    },
    { id: 'reminders', title: 'Reminders', state: remindersOn ? 'on' : 'off', body: <RemindersCard /> },
    { id: 'duerule', title: 'Due-date rule', state: settings.earlyDueRule.enabled ? 'on' : 'off', body: <DueRuleCard /> },
    { id: 'look', title: 'Look', state: themeName, body: <LookCard /> },
    { id: 'support', title: 'Support this', state: settings.supporter ? 'Supporter' : 'optional', body: <SupportCard /> },
    {
      id: 'about',
      title: 'About and privacy',
      state: `version ${APP_VERSION}`,
      body: <AboutCard />,
    },
  ]

  return (
    <div className="setup">
      <div className="setup-head">
        <h1 className="set-h1">Setup</h1>
        <Button onClick={() => navigate('/today')}>Done</Button>
      </div>
      <Card>
        <div className="setup-list">
          {sections.map((s) => (
            <div className="setup-item" key={s.id} id={`setup-${s.id}`}>
              <Disclosure
                summary={<Summary title={s.title} state={s.state} />}
                open={!!open[s.id]}
                onToggle={(on) => setOpen((o) => ({ ...o, [s.id]: on }))}
              >
                {s.body}
              </Disclosure>
            </div>
          ))}
        </div>
      </Card>
      <Text variant="small" muted>
        <a className="set-back" href="#/history">Backups are under History &amp; backup.</a>
      </Text>
    </div>
  )
}
