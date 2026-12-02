// ProgressBar: <ProgressBar value={45} max={120} label="Today" valueText="45m of 2h" tone="accent" />
// tone: 'accent' | 'ahead' | 'warn' | 'critical'. The label and valueText are always visible text,
// so the bar is never the only carrier of the number.
import { cx } from './cx'

export interface ProgressBarProps {
  value: number
  max: number
  label: string
  valueText?: string
  tone?: 'accent' | 'ahead' | 'warn' | 'critical'
}

export function ProgressBar({ value, max, label, valueText, tone = 'accent' }: ProgressBarProps) {
  const pct = max <= 0 ? 0 : Math.min(100, Math.max(0, (value / max) * 100))
  return (
    <div className={cx('u-progress', tone !== 'accent' && `u-progress--${tone}`)}>
      <div className="u-progress-head">
        <span>{label}</span>
        {valueText ? <span>{valueText}</span> : null}
      </div>
      <div className="u-progress-track" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(max, Math.max(0, value))} aria-valuetext={valueText}>
        <div className="u-progress-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}
