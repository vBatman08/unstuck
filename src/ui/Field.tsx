// Field + input wrappers. Every input has a visible label, optional hint and error text, and is
// wired with aria-describedby / aria-invalid. All onChange callbacks receive the value, not the event.
//   <TextInput label="Task name" value={v} onChange={setV} error={err} />
//   <NumberInput label="Minutes" value={n} onChange={setN} min={0} suffix="min" />   // n: number | undefined
//   <Select label="Course" value={id} onChange={setId} options={[{ value: 'a', label: 'Econ' }]} />
//   <TimeInput label="Starts" value="09:00" onChange={...} />          ClockTime 'HH:mm'
//   <DateInput label="Day" value="2026-12-02" onChange={...} />        ISODate
//   <DateTimeInput label="Due" value="2026-12-02T09:00" onChange={...} />  ISODateTime
// Use <Field label=... id=...> directly only to wrap something custom.
import { useId } from 'react'
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react'
import { CircleAlert } from 'lucide-react'
import { cx } from './cx'

export interface FieldShellProps {
  label: string
  hint?: string
  error?: string
  /** Visually hide the label (it stays for screen readers). */
  hideLabel?: boolean
}

export interface FieldProps extends FieldShellProps {
  id: string
  children: ReactNode
}

export function Field({ id, label, hint, error, hideLabel, children }: FieldProps) {
  return (
    <div className="u-field">
      <label htmlFor={id} className={cx('u-field-label', hideLabel && 'u-sr-only')}>
        {label}
      </label>
      {hint ? (
        <span id={`${id}-hint`} className="u-field-hint">
          {hint}
        </span>
      ) : null}
      {children}
      {error ? (
        <span id={`${id}-err`} className="u-field-error" role="alert">
          <CircleAlert aria-hidden="true" />
          {error}
        </span>
      ) : null}
    </div>
  )
}

function describedBy(id: string, hint?: string, error?: string) {
  const ids = [hint ? `${id}-hint` : '', error ? `${id}-err` : ''].filter(Boolean).join(' ')
  return ids || undefined
}

type NativeInput = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'id' | 'type'>

export interface TextInputProps extends FieldShellProps, NativeInput {
  value: string
  onChange: (value: string) => void
  type?: 'text' | 'search' | 'url' | 'email'
  id?: string
}

export function TextInput({ label, hint, error, hideLabel, value, onChange, type = 'text', id, className, ...rest }: TextInputProps) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <Field id={fid} label={label} hint={hint} error={error} hideLabel={hideLabel}>
      <input
        id={fid}
        type={type}
        className={cx('u-input', className)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fid, hint, error)}
        {...rest}
      />
    </Field>
  )
}

export interface TextAreaProps extends FieldShellProps, Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value' | 'id'> {
  value: string
  onChange: (value: string) => void
  id?: string
}

export function TextArea({ label, hint, error, hideLabel, value, onChange, id, className, rows = 3, ...rest }: TextAreaProps) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <Field id={fid} label={label} hint={hint} error={error} hideLabel={hideLabel}>
      <textarea
        id={fid}
        rows={rows}
        className={cx('u-input', className)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fid, hint, error)}
        {...rest}
      />
    </Field>
  )
}

export interface NumberInputProps extends FieldShellProps, Omit<NativeInput, 'min' | 'max' | 'step'> {
  /** undefined = empty field. */
  value: number | undefined
  onChange: (value: number | undefined) => void
  min?: number
  max?: number
  step?: number
  /** Unit shown inside the field, e.g. "min". */
  suffix?: string
  id?: string
}

export function NumberInput({ label, hint, error, hideLabel, value, onChange, min, max, step, suffix, id, className, ...rest }: NumberInputProps) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <Field id={fid} label={label} hint={hint} error={error} hideLabel={hideLabel}>
      <div className="u-input-wrap">
        <input
          id={fid}
          type="number"
          inputMode="numeric"
          className={cx('u-input', suffix && 'u-input--suffix', className)}
          value={value === undefined || Number.isNaN(value) ? '' : value}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            const raw = e.target.value
            if (raw === '') return onChange(undefined)
            const n = Number(raw)
            onChange(Number.isNaN(n) ? undefined : n)
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(fid, hint, error)}
          {...rest}
        />
        {suffix ? (
          <span className="u-input-suffix" aria-hidden="true">
            {suffix}
          </span>
        ) : null}
      </div>
    </Field>
  )
}

export interface SelectOption {
  value: string
  label: string
  disabled?: boolean
}

export interface SelectProps extends FieldShellProps, Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value' | 'id'> {
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  id?: string
}

export function Select({ label, hint, error, hideLabel, value, onChange, options, id, className, ...rest }: SelectProps) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <Field id={fid} label={label} hint={hint} error={error} hideLabel={hideLabel}>
      <select
        id={fid}
        className={cx('u-input', className)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fid, hint, error)}
        {...rest}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  )
}

interface PickerProps extends FieldShellProps, Omit<NativeInput, 'min' | 'max'> {
  value: string
  onChange: (value: string) => void
  min?: string
  max?: string
  id?: string
}

function Picker({ kind, label, hint, error, hideLabel, value, onChange, id, className, ...rest }: PickerProps & { kind: 'time' | 'date' | 'datetime-local' }) {
  const auto = useId()
  const fid = id ?? auto
  return (
    <Field id={fid} label={label} hint={hint} error={error} hideLabel={hideLabel}>
      <input
        id={fid}
        type={kind}
        className={cx('u-input', className)}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(fid, hint, error)}
        {...rest}
      />
    </Field>
  )
}

/** Value is ClockTime 'HH:mm'. */
export function TimeInput(props: PickerProps) {
  return <Picker kind="time" {...props} />
}
/** Value is ISODate 'YYYY-MM-DD'. */
export function DateInput(props: PickerProps) {
  return <Picker kind="date" {...props} />
}
/** Value is ISODateTime 'YYYY-MM-DDTHH:mm'. */
export function DateTimeInput(props: PickerProps) {
  return <Picker kind="datetime-local" {...props} />
}
