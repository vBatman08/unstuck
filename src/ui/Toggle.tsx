// Toggle: on/off switch for settings, with label and optional hint.
//   <Toggle label="Block-start reminders" hint="Only while the app is open." checked={on} onChange={setOn} />
import { useId } from 'react'

export interface ToggleProps {
  label: string
  hint?: string
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}

export function Toggle({ label, hint, checked, onChange, disabled }: ToggleProps) {
  const id = useId()
  return (
    <label className="u-toggle" htmlFor={id}>
      <span className="u-toggle-text">
        <span className="u-toggle-label">{label}</span>
        {hint ? <span className="u-toggle-hint">{hint}</span> : null}
      </span>
      <input id={id} type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="u-toggle-track" aria-hidden="true" />
    </label>
  )
}
