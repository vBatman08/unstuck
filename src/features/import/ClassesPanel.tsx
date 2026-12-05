// Step 1 of the guided import: which class each Canvas class is. Short editable names, New class / an existing class / No class.
import { useId } from 'react'
import { Pencil } from 'lucide-react'
import type { Course } from '../../types'
import { Button, Stack, Tag, Text } from '../../ui'
import { shortClassName } from '../courses/nickname'
import { CREATE, NONE } from './reviewState'

export interface ClassesPanelProps {
  /** Distinct Canvas class names still to choose. */
  names: string[]
  courses: Course[]
  /** Class choices (Canvas name -> course id, CREATE or NONE). */
  mapping: Record<string, string>
  onMapping: (m: Record<string, string>) => void
  /** Short name for each Canvas class that becomes a new class (Canvas name -> short name). */
  newNames: Record<string, string>
  onNewNames: (m: Record<string, string>) => void
  onContinue: () => void
}

export function ClassesPanel(p: ClassesPanelProps) {
  const heading = useId()
  const classOptions = [{ value: CREATE, label: 'New class' }, ...p.courses.map((c) => ({ value: c.id, label: c.name })), { value: NONE, label: 'No class' }]
  return (
    <section className="imp-card" aria-labelledby={heading}>
      <Stack gap={3}>
        <h3 id={heading} className="imp-h" tabIndex={-1} data-walk-focus>
          Classes
        </h3>
        <ul className="imp-list imp-classes">
          {p.names.map((n) => {
            const choice = p.mapping[n] ?? NONE
            const existing = p.courses.find((c) => c.id === choice)
            const text = existing ? existing.name : (p.newNames[n] ?? shortClassName(n))
            return (
              <li key={n} className="imp-cls">
                <div className="imp-cls-main">
                  {choice === CREATE ? (
                    <span className="imp-cls-edit">
                      <input
                        className="imp-cls-name"
                        value={p.newNames[n] ?? ''}
                        placeholder={shortClassName(n)}
                        aria-label={`Short name for ${n}`}
                        onChange={(e) => p.onNewNames({ ...p.newNames, [n]: e.target.value })}
                      />
                      <Pencil aria-hidden="true" />
                    </span>
                  ) : existing ? (
                    <Tag color={existing.color}>{existing.name}</Tag>
                  ) : (
                    <Text muted>{shortClassName(n)}</Text>
                  )}
                  {text.trim() !== n ? (
                    <Text variant="small" muted className="imp-cls-canvas">
                      Canvas: {n}
                    </Text>
                  ) : null}
                </div>
                <select className="u-input imp-cls-select" aria-label={`Class for ${n}`} value={choice} onChange={(e) => p.onMapping({ ...p.mapping, [n]: e.target.value })}>
                  {classOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </li>
            )
          })}
        </ul>
        <div>
          <Button size="lg" onClick={p.onContinue}>
            Continue
          </Button>
        </div>
      </Stack>
    </section>
  )
}
