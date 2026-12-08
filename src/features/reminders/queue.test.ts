import { describe, expect, it } from 'vitest'
import type { Reminder } from '../../types'
import { buildQueue, headsUp, parseStored, toStored } from './queue'

const r = (at: string, tag: string, kind: Reminder['kind'] = 'blockStart', body = 'Maths, 30m. Starts now.'): Reminder => ({
  at,
  kind,
  title: 'T',
  body,
  tag,
})

describe('headsUp', () => {
  const now = '2026-12-08T10:00'
  it('moves a block 5 minutes earlier and changes the last sentence', () => {
    const [x] = headsUp([r('2026-12-08T10:30', 'block:a')], now)
    expect(x.at).toBe('2026-12-08T10:25')
    expect(x.body).toBe('Maths, 30m. Starts in 5 minutes.')
    expect(x.tag).toBe('block:a')
  })
  it('moves a block exactly 5 minutes away', () => {
    expect(headsUp([r('2026-12-08T10:05', 'b')], now)[0].at).toBe('2026-12-08T10:00')
  })
  it('keeps a block less than 5 minutes away', () => {
    const [x] = headsUp([r('2026-12-08T10:04', 'b')], now)
    expect(x.at).toBe('2026-12-08T10:04')
    expect(x.body).toContain('Starts now.')
  })
  it('crosses midnight', () => {
    expect(headsUp([r('2026-12-09T00:02', 'b')], '2026-12-08T23:00')[0].at).toBe('2026-12-08T23:57')
  })
  it('leaves other kinds alone', () => {
    const f = r('2026-12-08T11:00', 'f', 'fallingBehind', 'x')
    expect(headsUp([f], now)).toEqual([f])
  })
})

describe('buildQueue', () => {
  const now = '2026-12-08T10:00'
  it('keeps ones up to 10 minutes past, drops older ones', () => {
    const q = buildQueue([r('2026-12-08T09:50', 'late'), r('2026-12-08T09:49', 'old')], [], now)
    expect(q.map((x) => x.tag)).toEqual(['late'])
  })
  it('merges, drops past, de-duplicates by tag and sorts', () => {
    const q = buildQueue(
      [r('2026-12-08T12:00', 'a'), r('2026-12-08T09:30', 'old'), r('2026-12-08T10:00', 'now')],
      [r('2026-12-08T11:00', 'b'), r('2026-12-08T13:00', 'a')],
      now,
    )
    expect(q.map((x) => x.tag)).toEqual(['now', 'b', 'a'])
    expect(q[2].at).toBe('2026-12-08T12:00')
  })
  it('keeps at most 40', () => {
    const many = Array.from({ length: 60 }, (_, i) => r(`2026-12-09T${String(i % 24).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`, `t${i}`))
    expect(buildQueue(many, [], now)).toHaveLength(40)
  })
})

describe('toStored / parseStored', () => {
  it('round-trips and uses local time', () => {
    const q = toStored([{ ...r('2026-12-08T10:30', 'a'), url: '#/today?recap=1' }, r('2026-12-08T10:40', 'b')])
    expect(q.v).toBe(1)
    expect(q.items[0].atMs).toBe(new Date(2026, 11, 8, 10, 30).getTime())
    expect(q.items[0].url).toBe('#/today?recap=1')
    expect('url' in q.items[1]).toBe(false)
    expect(parseStored(JSON.parse(JSON.stringify(q)))).toEqual(q)
  })
  it('rejects bad values and skips bad items', () => {
    for (const bad of [null, undefined, 'x', 3, {}, { v: 2, items: [] }, { v: 1, items: 'no' }]) expect(parseStored(bad)).toBeNull()
    const p = parseStored({ v: 1, items: [null, { tag: 'a' }, { tag: 'b', atMs: 5, title: 't', body: 'b' }, { tag: '', atMs: 1, title: '', body: '' }] })
    expect(p?.items.map((i) => i.tag)).toEqual(['b'])
  })
})
