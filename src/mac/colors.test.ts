import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { COURSE_COLORS, courseColor } from './colors'

const css = readFileSync(new URL('../ui/tokens.css', import.meta.url), 'utf8')

/** The declarations of the first block whose selector list starts with `:root,` (the light theme). */
function lightBlock(): string {
  const start = css.indexOf(':root,\n:root[data-theme=\'light\']')
  expect(start).toBeGreaterThan(-1)
  return css.slice(start, css.indexOf('}', start))
}

describe('COURSE_COLORS', () => {
  it('matches the light theme in tokens.css', () => {
    const block = lightBlock()
    const fg = /--on-course:\s*(#[0-9a-fA-F]{6})/.exec(block)?.[1]
    expect(fg).toBeDefined()
    expect(COURSE_COLORS).toHaveLength(8)
    COURSE_COLORS.forEach((c, i) => {
      const bg = new RegExp(`--course-${i}:\\s*(#[0-9a-fA-F]{6})`).exec(block)?.[1]
      expect(c).toEqual({ bg, fg })
    })
  })
  it('wraps like the website tag', () => {
    expect(courseColor(8)).toEqual(COURSE_COLORS[0])
    expect(courseColor(-1)).toEqual(COURSE_COLORS[7])
    expect(courseColor(Number.NaN)).toEqual(COURSE_COLORS[0])
  })
})
