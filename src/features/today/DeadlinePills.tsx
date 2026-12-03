// Countdown pills, one per deadline group; highlighted when due within 3 days.
import { AlarmClock, Clock } from 'lucide-react'
import { fmtCountdown, fmtDue } from '../../engine/time'
import { navigate } from '../../lib/router'
import type { DeadlineGroup } from './logic'

const MAX = 6

export function DeadlinePills({ groups }: { groups: DeadlineGroup[] }) {
  if (groups.length === 0) return null
  const shown = groups.slice(0, MAX)
  const more = groups.length - shown.length
  return (
    <ul className="pills" aria-label="Upcoming deadlines" tabIndex={0}>
      {shown.map((g) => (
        <li key={g.key} className={g.soon ? 'pill pill--soon' : 'pill'}>
          {g.soon ? <AlarmClock aria-hidden="true" /> : <Clock aria-hidden="true" />}
          <span className="pill-title">{g.label}</span>
          <span className="pill-when">
            {fmtDue(g.due)}, {fmtCountdown(g.minutesToDue)}
          </span>
          {g.soon ? <span className="u-sr-only">Due within 3 days.</span> : null}
        </li>
      ))}
      {more > 0 ? (
        <li>
          <a
            className="pill pill--more"
            href="#/tasks"
            onClick={(e) => {
              e.preventDefault()
              navigate('/tasks')
            }}
          >
            +{more} more
          </a>
        </li>
      ) : null}
    </ul>
  )
}
