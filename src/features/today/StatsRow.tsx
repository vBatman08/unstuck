// Header numbers: study done, slack left, pushed in the last 3 days. Emphasis only for problems,
// and always with a word and icon as well as colour.
import { CircleAlert, TriangleAlert } from 'lucide-react'
import { fmtMin } from '../../engine/time'
import { Text } from '../../ui'
import { studyDoneParts } from './logic'
import type { Tone } from './logic'

interface StatProps {
  label: string
  value: string
  tone?: Tone
  note?: string
  /** Smaller second line under the value. */
  sub?: string
  /** Extra class on the value, for text values that may wrap. */
  valueClass?: string
}

function Stat({ label, value, tone = 'none', note, sub, valueClass }: StatProps) {
  return (
    <div className={`stat stat--${tone}`}>
      <Text variant="small" muted as="span">
        {label}
      </Text>
      <Text variant="title" as="span" numeric className={valueClass ? `stat-value ${valueClass}` : 'stat-value'}>
        {value}
      </Text>
      {sub ? (
        <Text variant="small" muted as="span" numeric className="stat-sub">
          {sub}
        </Text>
      ) : null}
      {tone !== 'none' && note ? (
        <Text variant="small" strong as="span" className="stat-note">
          {tone === 'critical' ? <CircleAlert aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
          {note}
        </Text>
      ) : null}
    </div>
  )
}

export interface StatsRowProps {
  loggedMin: number
  totalMin: number
  /** undefined when nothing is left to do. */
  slackMin: number | undefined
  slackTone: Tone
  pushedMin: number
  pushedTone: Tone
}

export function StatsRow(p: StatsRowProps) {
  const study = studyDoneParts(p.loggedMin, p.totalMin)
  return (
    <div className="stats" role="group" aria-label="Your numbers">
      <Stat label="Study done" value={study.value} sub={study.of} />
      <Stat
        label="Slack left"
        value={p.slackMin === undefined ? 'None needed' : fmtMin(p.slackMin)}
        valueClass={p.slackMin === undefined ? 'stat-value--text' : undefined}
        tone={p.slackTone}
        note={p.slackTone === 'critical' ? 'No spare time' : 'Low'}
      />
      <Stat label="Pushed, last 3 days" value={fmtMin(p.pushedMin)} tone={p.pushedTone} note={p.pushedTone === 'critical' ? 'Very high' : 'High'} />
    </div>
  )
}
