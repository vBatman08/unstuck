// MinutesStepper: - / + control for a duration with a readable value ("1h 15m").
//   <MinutesStepper label="Daily homework" value={min} onChange={setMin} step={15} min={0} max={480} />
// step: 5 or 15 (any positive number works). Buttons disable at min/max. Value is announced politely.
import { Minus, Plus } from 'lucide-react'
import { fmtMin } from '../engine/time'
import { IconButton } from './IconButton'

export interface MinutesStepperProps {
  label: string
  value: number
  onChange: (value: number) => void
  step?: 5 | 15 | number
  min?: number
  max?: number
  hideLabel?: boolean
}

export function MinutesStepper({ label, value, onChange, step = 15, min = 0, max = 24 * 60, hideLabel }: MinutesStepperProps) {
  const dec = () => onChange(Math.max(min, value - step))
  const inc = () => onChange(Math.min(max, value + step))
  return (
    <div className="u-field" role="group" aria-label={label}>
      <span className={hideLabel ? 'u-sr-only' : 'u-field-label'} aria-hidden="true">
        {label}
      </span>
      <div className="u-stepper">
        <IconButton variant="secondary" aria-label={`Less: minus ${step} minutes`} icon={<Minus aria-hidden="true" />} onClick={dec} disabled={value <= min} />
        <span className="u-stepper-value" aria-live="polite" aria-atomic="true">
          {fmtMin(value)}
        </span>
        <IconButton variant="secondary" aria-label={`More: plus ${step} minutes`} icon={<Plus aria-hidden="true" />} onClick={inc} disabled={value >= max} />
      </div>
    </div>
  )
}
