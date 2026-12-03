// Tabs: the planner's underline tab links, for switching between views of one page.
//   <Tabs ariaLabel="Views" current="today" items={[{ id: 'today', label: 'Schedule', href: '#/today' }, ...]} />
// Renders <nav aria-label> with plain links; the current one carries aria-current="page" and an
// underline (plus bolder text, so it is not colour alone). Scrolls sideways if it ever overflows.
import { cx } from './cx'

export interface TabItem {
  id: string
  label: string
  href: string
}

export interface TabsProps {
  items: TabItem[]
  current: string
  ariaLabel: string
}

export function Tabs({ items, current, ariaLabel }: TabsProps) {
  return (
    <nav className="u-tabs" aria-label={ariaLabel}>
      {items.map((t) => (
        <a key={t.id} href={t.href} className={cx('u-tab', t.id === current && 'u-tab--on')} aria-current={t.id === current ? 'page' : undefined}>
          {t.label}
        </a>
      ))}
    </nav>
  )
}
