// Header numbers: study done, slack left, pushed in the last 3 days, as the planner's stat tiles.
// Emphasis only for problems, and always with a word as well as colour.
import { fmtMin } from '../../engine/time'
import { Stat } from '../../ui'
import type { Tone } from '../today/logic'

export interface StatsRowProps {
  loggedMin: number
  totalMin: number
  /** undefined when nothing is left to do. */
  slackMin: number | undefined
  slackTone: Tone
  pushedMin: number
  pushedTone: Tone
}

const toneOf = (t: Tone): 'default' | 'warn' | 'critical' => (t === 'none' ? 'default' : t)

export function StatsRow(p: StatsRowProps) {
    return (
    <div className="hdr-stats" role="group" aria-label="Your numbers">
      <Stat label="Study done" value={
          <>
            <span className="u-stat-nw">{fmtMin(p.loggedMin)} /</span> <span className="u-stat-nw">{fmtMin(p.totalMin)}</span>
          </>
        } />
      <Stat
        label="Slack left"
        value={p.slackMin === undefined ? 'None needed' : <span className="u-stat-nw">{fmtMin(p.slackMin)}</span>}
        tone={toneOf(p.slackTone)}
        note={p.slackTone === 'critical' ? 'No spare time' : p.slackTone === 'warn' ? 'Low' : undefined}
      />
      <Stat
        label="Pushed, last 3 days"
        value={<span className="u-stat-nw">{fmtMin(p.pushedMin)}</span>}
        tone={toneOf(p.pushedTone)}
        note={p.pushedTone === 'critical' ? 'Very high' : p.pushedTone === 'warn' ? 'High' : undefined}
      />
    </div>
  )
}
