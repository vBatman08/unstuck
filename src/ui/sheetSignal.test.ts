import { describe, expect, it } from 'vitest'
import { trackOpenSheet } from './Sheet'

function fakeRoot() {
  const attrs = new Set<string>()
  return {
    attrs,
    setAttribute: (n: string) => void attrs.add(n),
    removeAttribute: (n: string) => void attrs.delete(n),
  }
}

describe('trackOpenSheet', () => {
  it('counts sheets instead of toggling', () => {
    const root = fakeRoot()
    const a = trackOpenSheet(root)
    const b = trackOpenSheet(root)
    expect(root.attrs.has('data-sheet-open')).toBe(true)
    a()
    expect(root.attrs.has('data-sheet-open')).toBe(true)
    b()
    expect(root.attrs.has('data-sheet-open')).toBe(false)
  })
  it('ignores a repeated release', () => {
    const root = fakeRoot()
    const a = trackOpenSheet(root)
    const b = trackOpenSheet(root)
    a()
    a()
    expect(root.attrs.has('data-sheet-open')).toBe(true)
    b()
    expect(root.attrs.has('data-sheet-open')).toBe(false)
  })
})
