import type { SelectOption } from '../../ui'
import type { Course } from '../../types'

/** Options for a class <Select>: "No class" first. */
export function classOptions(courses: Course[]): SelectOption[] {
  return [{ value: '', label: 'No class' }, ...courses.map((c) => ({ value: c.id, label: c.name }))]
}
