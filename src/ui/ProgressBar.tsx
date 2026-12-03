// ProgressBar: the planner's thin .bar (6px).
//   <ProgressBar value={45} max={120} label="Today" valueText="45m of 2h" tone="accent" />
// tone: 'accent' | 'ahead' | 'warn' | 'critical', plus the planner's 'full' (amber, day is full)
// and 'over' (red, over capacity). Label and valueText are visible text unless hideLabel is set
// (then the label is still the accessible name; put the number in text next to the bar).
import { cx } from './cx'

export interface ProgressBarProps {
  value: number
  max: number
  label: string
  valueText?: string
  tone?: 'accent' | 'ahead' | 'warn' | 'critical' | 'full' | 'over'
  /** Hide the label/value line above the bar (accessible name stays). */
  hideLabel?: boolean
}

export function ProgressBar({ value, max, label, valueText, tone = 'accent', hideLabel }: ProgressBarProps) {
  const pct = max <= 0 ? 0 : Math.min(100, Math.max(0, (value / max) * 100))
  return (
    <div className={cx('u-progress', tone !== 'accent' && `u-progress--${tone}`)}>
      {hideLabel ? null : (
        <div className="u-progress-head">
          <span>{label}</span>
          {valueText ? <span>{valueText}</span> : null}
        </div>
      )}
      <div className="u-progress-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(max, Math.max(0, value))} aria-valuetext={valueText}>
        <div className="u-progress-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
