// Chip / ChipGroup: toggle pills for choosing from a short list.
//   Single: <ChipGroup label="Kind" options={[{value:'homework',label:'Homework'}]} value={k} onChange={setK} />
//   Multi:  <ChipGroup label="Days" multiple options={days} value={sel} onChange={setSel} />
//   Lone chip: <Chip selected={on} onClick={toggle}>Label</Chip>
// Selected chips get a thicker border and a check icon, so selection is not colour-only.
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Check } from 'lucide-react'
import { cx } from './cx'

export interface ChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-pressed'> {
  selected: boolean
  icon?: ReactNode
}

export function Chip({ selected, icon, className, children, type = 'button', ...rest }: ChipProps) {
  return (
    <button type={type} className={cx('u-chip', className)} aria-pressed={selected} {...rest}>
      {selected ? <Check aria-hidden="true" /> : icon}
      {children}
    </button>
  )
}

export interface ChipOption<T extends string> {
  value: T
  label: string
  disabled?: boolean
}

type ChipGroupProps<T extends string> = {
  label: string
  options: ChipOption<T>[]
  hideLabel?: boolean
} & (
  | { multiple?: false; value: T | undefined; onChange: (value: T) => void }
  | { multiple: true; value: T[]; onChange: (value: T[]) => void }
)

export function ChipGroup<T extends string>(props: ChipGroupProps<T>) {
  const { label, options, hideLabel } = props
  const isOn = (v: T) => (props.multiple ? props.value.includes(v) : props.value === v)
  const toggle = (v: T) => {
    if (props.multiple) {
      props.onChange(props.value.includes(v) ? props.value.filter((x) => x !== v) : [...props.value, v])
    } else {
      props.onChange(v)
    }
  }
  return (
    <fieldset className="u-chips">
      <legend className={hideLabel ? 'u-sr-only' : undefined}>{label}</legend>
      {options.map((o) => (
        <Chip key={o.value} selected={isOn(o.value)} disabled={o.disabled} onClick={() => toggle(o.value)}>
          {o.label}
        </Chip>
      ))}
    </fieldset>
  )
}
