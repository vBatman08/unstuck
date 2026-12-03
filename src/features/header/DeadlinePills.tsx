// Deadline pills in the planner's format: "5 days  Biology unit test · Dec 8". Amber at 3 days or less.
import { dateOf, daysBetween, fmtDate } from '../../engine/time'
import type { ISODate } from '../../types'
import { navigate } from '../../lib/router'
import { Pill } from '../../ui'
import type { DeadlineGroup } from '../today/logic'

const MAX = 6

/** 'today', '1 day', '4 days' (whole calendar days left). Past reads 'overdue'. */
export function dueBadge(days: number): string {
  return days < 0 ? 'overdue' : days === 0 ? 'today' : days === 1 ? '1 day' : `${days} days`
}

/** 'Dec 8' from a due date-time. */
export function shortDate(due: string): string {
  return fmtDate(dateOf(due)).split(' ').slice(1).join(' ')
}

export function DeadlinePills({ groups, today }: { groups: DeadlineGroup[]; today: ISODate }) {
  if (groups.length === 0) return null
  const shown = groups.slice(0, MAX)
  const more = groups.length - shown.length
  return (
    <ul className="hdr-pills" aria-label="Upcoming deadlines">
      {shown.map((g) => {
        const days = daysBetween(today, g.key)
        return (
          <li key={g.key}>
            <Pill badge={dueBadge(days)} tone={days <= 3 ? 'soon' : 'default'}>
              {g.label} · {shortDate(g.due)}
            </Pill>
          </li>
        )
      })}
      {more > 0 ? (
        <li>
          <a
            className="hdr-more"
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
