import { describe, expect, it } from 'vitest'
import { groupHomework, groupRange } from './groupPieces'
import type { Piece } from './pieces'

const p = (key: string, kind: 'chunk' | 'homework', minutes = 20, start?: string, end?: string, course?: string): Piece => ({
  key, date: '2026-12-04', kind, courseId: kind === 'homework' ? course ?? key : undefined, title: kind === 'homework' ? 'Homework' : key, minutes, partial: false,
  start: start as Piece['start'], end: end as Piece['end'], late: false, chunkRemainingMin: minutes, taskLeftMin: 0,
})

describe('groupHomework', () => {
  it('does not group two blocks of one class', () => {
    const r = groupHomework([p('h1', 'homework', 20, undefined, undefined, 'c1'), p('h2', 'homework', 20, undefined, undefined, 'c1')])
    expect(r.map((e) => e.type)).toEqual(['piece', 'piece'])
  })
  it('counts classes, not pieces', () => {
    const r = groupHomework([
      p('h1', 'homework', 20, undefined, undefined, 'c1'),
      p('h2', 'homework', 20, undefined, undefined, 'c1'),
      p('h3', 'homework', 20, undefined, undefined, 'c2'),
    ])
    expect(r).toHaveLength(1)
    const g = r[0]
    expect(g.type === 'group' && g.classes).toBe(2)
    expect(g.type === 'group' && g.pieces.length).toBe(3)
  })
  it('leaves a list without homework alone', () => {
    const r = groupHomework([p('a', 'chunk'), p('b', 'chunk')])
    expect(r.map((e) => e.type)).toEqual(['piece', 'piece'])
  })
  it('keeps one homework piece single', () => {
    const r = groupHomework([p('a', 'chunk'), p('h', 'homework')])
    expect(r.map((e) => e.type)).toEqual(['piece', 'piece'])
  })
  it('groups two or more at the first one, in order, with total minutes', () => {
    const r = groupHomework([p('a', 'chunk'), p('h1', 'homework', 20), p('b', 'chunk'), p('h2', 'homework', 30), p('h3', 'homework', 10)])
    expect(r).toHaveLength(3)
    expect(r[0].type).toBe('piece')
    const g = r[1]
    expect(g.type).toBe('group')
    if (g.type === 'group') {
      expect(g.pieces.map((x) => x.key)).toEqual(['h1', 'h2', 'h3'])
      expect(g.minutes).toBe(60)
    }
    expect(r[2].type).toBe('piece')
  })
  it('has a key that does not change when classes are checked off', () => {
    const three = groupHomework([p('h1', 'homework'), p('h2', 'homework'), p('h3', 'homework')])
    const two = groupHomework([p('h2', 'homework'), p('h3', 'homework')])
    expect(three[0].key).toBe(two[0].key)
  })
  it('handles an empty list', () => {
    expect(groupHomework([])).toEqual([])
  })
})

describe('groupRange', () => {
  it('spans back-to-back pieces', () => {
    expect(groupRange([p('a', 'homework', 20, '16:00', '16:20'), p('b', 'homework', 20, '16:20', '16:40')])).toEqual({ start: '16:00', end: '16:40' })
  })
  it('is undefined with a gap or no times', () => {
    expect(groupRange([p('a', 'homework', 20, '16:00', '16:20'), p('b', 'homework', 20, '17:00', '17:20')])).toBeUndefined()
    expect(groupRange([p('a', 'homework')])).toBeUndefined()
  })
})
