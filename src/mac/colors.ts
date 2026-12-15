// The 8 course colours of the light theme, as the website's tag shows them: fill and text.
// Kept in step with src/ui/tokens.css by colors.test.ts. Pure.
export interface CourseColor {
  bg: string
  fg: string
}

export const COURSE_COLORS: readonly CourseColor[] = [
  { bg: '#3f5bd9', fg: '#ffffff' },
  { bg: '#c0461b', fg: '#ffffff' },
  { bg: '#7a3fd1', fg: '#ffffff' },
  { bg: '#177540', fg: '#ffffff' },
  { bg: '#0b7489', fg: '#ffffff' },
  { bg: '#945b00', fg: '#ffffff' },
  { bg: '#b0305f', fg: '#ffffff' },
  { bg: '#4d6b00', fg: '#ffffff' },
]

/** The pair for a course's colour index (wraps, like the website's Tag). */
export function courseColor(index: number): CourseColor {
  const n = Number.isFinite(index) ? Math.trunc(index) : 0
  return COURSE_COLORS[((n % 8) + 8) % 8]
}
