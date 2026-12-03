import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchFeed } from '../lib/fetchFeed'
import { busyEvents, canvasCandidates, guessKind, parseIcs } from './ics'
import { initialState } from './initial'
import { fromDate } from './time'
import type { AppState } from '../types'

const utcToLocal = (y: number, mo: number, d: number, h: number, mi: number) =>
  fromDate(new Date(Date.UTC(y, mo - 1, d, h, mi)))

const CANVAS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//Instructure Canvas//End User Calendar//EN',
  'BEGIN:VEVENT',
  'UID:event-assignment-1001',
  'DTSTART:20261215T045900Z',
  'DTEND:20261215T045900Z',
  'SUMMARY:Essay 2 [ENGL 101 - Fall]',
  'DESCRIPTION:Write 5 pages\\, double spaced\\; cite sources.\\nSee rubric.',
  'URL:https://canvas.example.edu/courses/1/assignments/1001',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:event-assignment-1002',
  'DTSTART;VALUE=DATE:20261216',
  'DTEND;VALUE=DATE:20261216',
  'SUMMARY:Reading response 4 [HIST 110]',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:event-assignment-override-1003',
  'DTSTART:20261218T150000Z',
  'SUMMARY:Midterm exam [CHEM 201 - Fall]',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:event-calendar-event-77',
  'DTSTART:20261217T170000Z',
  'SUMMARY:Office hours [ENGL 101 - Fall]',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:event-assignment-1004',
  'DTSTART:20261220T180000Z',
  'SUMMARY:Lab report: Titration\\, part 1 and a very long title that needs',
  ' folding across lines [CHEM 201 - Fall]',
  'END:VEVENT',
  'BEGIN:VEVENT',
  'UID:event-assignment-1005',
  'DTSTART:20251101T180000Z',
  'SUMMARY:Old quiz [ENGL 101 - Fall]',
  'END:VEVENT',
  'END:VCALENDAR',
  '',
].join('\r\n')

const NOW = '2026-12-01T12:00'

describe('parseIcs', () => {
  const events = parseIcs(CANVAS)

  it('parses all events from CRLF input', () => {
    expect(events).toHaveLength(6)
    expect(events[0].uid).toBe('event-assignment-1001')
  })
  it('unescapes text and keeps url', () => {
    expect(events[0].description).toBe('Write 5 pages, double spaced; cite sources.\nSee rubric.')
    expect(events[0].url).toBe('https://canvas.example.edu/courses/1/assignments/1001')
  })
  it('converts UTC to local wall time', () => {
    expect(events[0].start).toBe(utcToLocal(2026, 12, 15, 4, 59))
  })
  it('reads DATE values as all-day', () => {
    expect(events[1].allDay).toBe(true)
    expect(events[1].start).toBe('2026-12-16T00:00')
    expect(events[0].allDay).toBe(false)
  })
  it('unfolds long lines', () => {
    expect(events[4].summary).toBe(
      'Lab report: Titration, part 1 and a very long title that needsfolding across lines [CHEM 201 - Fall]',
    )
  })
  it('works with LF line endings', () => {
    expect(parseIcs(CANVAS.replace(/\r\n/g, '\n'))).toHaveLength(6)
  })
  it('converts TZID times using Intl (winter, UTC-5)', () => {
    const e = parseIcs(
      'BEGIN:VEVENT\nUID:a\nDTSTART;TZID=America/New_York:20261215T140000\nSUMMARY:x\nEND:VEVENT',
    )
    expect(e[0].start).toBe(utcToLocal(2026, 12, 15, 19, 0))
  })
  it('converts TZID times using Intl (summer, UTC-4)', () => {
    const e = parseIcs(
      'BEGIN:VEVENT\nUID:a\nDTSTART;TZID=America/New_York:20260715T140000\nSUMMARY:x\nEND:VEVENT',
    )
    expect(e[0].start).toBe(utcToLocal(2026, 7, 15, 18, 0))
  })
  it('converts TZID with a zone ahead of UTC across midnight', () => {
    const e = parseIcs(
      'BEGIN:VEVENT\nUID:a\nDTSTART;TZID=Asia/Tokyo:20261215T010000\nSUMMARY:x\nEND:VEVENT',
    )
    expect(e[0].start).toBe(utcToLocal(2026, 12, 14, 16, 0))
  })
  it('treats floating times as already local', () => {
    const e = parseIcs('BEGIN:VEVENT\nUID:a\nDTSTART:20261215T093000\nSUMMARY:x\nEND:VEVENT')
    expect(e[0].start).toBe('2026-12-15T09:30')
  })
  it('treats an unknown TZID as floating', () => {
    const e = parseIcs('BEGIN:VEVENT\nUID:a\nDTSTART;TZID=Nowhere/Land:20261215T093000\nSUMMARY:x\nEND:VEVENT')
    expect(e[0].start).toBe('2026-12-15T09:30')
  })
  it('skips events without DTSTART', () => {
    expect(parseIcs('BEGIN:VEVENT\nUID:a\nSUMMARY:x\nEND:VEVENT')).toEqual([])
  })
  it('ignores properties inside nested VALARM', () => {
    const e = parseIcs(
      'BEGIN:VEVENT\nUID:a\nDTSTART:20261215T093000\nSUMMARY:real\nBEGIN:VALARM\nSUMMARY:alarm\nTRIGGER:-PT10M\nEND:VALARM\nEND:VEVENT',
    )
    expect(e).toHaveLength(1)
    expect(e[0].summary).toBe('real')
  })
  it('never throws on junk', () => {
    expect(parseIcs('')).toEqual([])
    expect(parseIcs('not a calendar at all \u0000\u0001')).toEqual([])
    expect(parseIcs('BEGIN:VEVENT\nDTSTART:garbage\nEND:VEVENT')).toEqual([])
    expect(() => parseIcs('BEGIN:VEVENT\n:::\n;;;\nDTSTART\nEND:VEVENT\nEND:VEVENT')).not.toThrow()
    expect(parseIcs(undefined as unknown as string)).toEqual([])
  })
  it('reads DURATION, TRANSP and EXDATE lists', () => {
    const e = parseIcs(
      'BEGIN:VEVENT\nUID:a\nDTSTART:20261215T090000\nDURATION:PT1H30M\nTRANSP:TRANSPARENT\nRRULE:FREQ=DAILY\nEXDATE:20261216T090000,20261217T090000\nSUMMARY:x\nEND:VEVENT',
    )[0]
    expect(e.end).toBe('2026-12-15T10:30')
    expect(e.transparent).toBe(true)
    expect(e.rrule).toBe('FREQ=DAILY')
    expect(e.exdates).toEqual(['2026-12-16T09:00', '2026-12-17T09:00'])
  })
})

describe('canvasCandidates', () => {
  const events = parseIcs(CANVAS)
  const cands = canvasCandidates(events, initialState(), NOW)

  it('keeps assignments and overrides, drops calendar events', () => {
    expect(cands.map((c) => c.uid).sort()).toEqual([
      'event-assignment-1001',
      'event-assignment-1002',
      'event-assignment-1004',
      'event-assignment-1005',
      'event-assignment-override-1003',
    ])
  })
  it('sorts by due', () => {
    const dues = cands.map((c) => c.due)
    expect(dues).toEqual([...dues].sort())
  })
  it('splits title and course', () => {
    const c = cands.find((x) => x.uid === 'event-assignment-1001')!
    expect(c.title).toBe('Essay 2')
    expect(c.courseName).toBe('ENGL 101 - Fall')
  })
  it('puts all-day assignments at 23:59', () => {
    expect(cands.find((x) => x.uid === 'event-assignment-1002')!.due).toBe('2026-12-16T23:59')
  })
  it('guesses kinds and estimates', () => {
    const k = (uid: string) => cands.find((x) => x.uid === uid)!
    expect(k('event-assignment-1001')).toMatchObject({ kind: 'project', estMin: 180 })
    expect(k('event-assignment-1002')).toMatchObject({ kind: 'homework', estMin: 30 })
    expect(k('event-assignment-override-1003')).toMatchObject({ kind: 'test', estMin: 240 })
    expect(k('event-assignment-1004').kind).toBe('project')
    expect(k('event-assignment-1005').kind).toBe('test')
  })
  it('excludes past items', () => {
    expect(cands.find((x) => x.uid === 'event-assignment-1005')!.include).toBe(false)
    expect(cands.find((x) => x.uid === 'event-assignment-1002')!.include).toBe(true)
  })
  it('excludes ignored uids', () => {
    const s: AppState = { ...initialState(), ignoredUids: ['event-assignment-1002'] }
    const c = canvasCandidates(events, s, NOW)
    expect(c.find((x) => x.uid === 'event-assignment-1002')!.include).toBe(false)
    expect(c.find((x) => x.uid === 'event-assignment-1004')!.include).toBe(true)
  })
  it('sets existingTaskId for already-imported uids', () => {
    const s = initialState()
    s.tasks.push({
      id: 'T1',
      title: 'Essay 2',
      kind: 'project',
      due: '2026-12-15T04:59',
      originalDue: '2026-12-15T04:59',
      chunks: [],
      source: { type: 'canvas', uid: 'event-assignment-1001' },
      createdOn: '2026-11-01',
    })
    const c = canvasCandidates(events, s, NOW)
    expect(c.find((x) => x.uid === 'event-assignment-1001')!.existingTaskId).toBe('T1')
    expect(c.find((x) => x.uid === 'event-assignment-1002')!.existingTaskId).toBeUndefined()
  })
  it('applies the early-due rule when enabled and keeps originalDue', () => {
    const s = initialState()
    s.settings.earlyDueRule = { enabled: true, cutoff: '09:00', moveTo: '21:00' }
    const ev = parseIcs('BEGIN:VEVENT\nUID:event-assignment-9\nDTSTART:20261215T070000\nSUMMARY:HW 5 [MATH 1]\nEND:VEVENT')
    const c = canvasCandidates(ev, s, NOW)[0]
    expect(c.originalDue).toBe('2026-12-15T07:00')
    expect(c.due).toBe('2026-12-14T21:00')
    const off = canvasCandidates(ev, initialState(), NOW)[0]
    expect(off.due).toBe('2026-12-15T07:00')
  })
  it('treats every event as a candidate in a generic feed', () => {
    const ev = parseIcs(
      'BEGIN:VEVENT\nUID:abc@google.com\nDTSTART:20261215T100000\nSUMMARY:Dentist\nEND:VEVENT\nBEGIN:VEVENT\nUID:def\nDTSTART:20261216T100000\nSUMMARY:Quiz 3 [BIO]\nEND:VEVENT',
    )
    const c = canvasCandidates(ev, initialState(), NOW)
    expect(c.map((x) => x.title)).toEqual(['Dentist', 'Quiz 3'])
    expect(c[0].courseName).toBeUndefined()
    expect(c[1].kind).toBe('test')
  })
})

describe('guessKind', () => {
  it('lets project words win over test words', () => {
    expect(guessKind('Final essay: rhetorical analysis')).toBe('project')
    expect(guessKind('Final project')).toBe('project')
    expect(guessKind('Essay test review')).toBe('project')
  })
  it('keeps tests as tests', () => {
    expect(guessKind('Final exam')).toBe('test')
    expect(guessKind('Final')).toBe('test')
    expect(guessKind('Unit 5 Test')).toBe('test')
  })
})

describe('busyEvents', () => {
  const mk = (extra: string, start = '20261207T090000', end = '20261207T100000') =>
    parseIcs(`BEGIN:VEVENT\nUID:u1\nDTSTART:${start}\nDTEND:${end}\nSUMMARY:Gym\n${extra}\nEND:VEVENT`)
  // 2026-12-07 is a Monday.

  it('returns a single event inside the range with a deterministic id', () => {
    const b = busyEvents(mk(''), 'cal1', '2026-12-07', '2026-12-07')
    expect(b).toEqual([
      { id: 'cal1:u1:2026-12-07T09:00', start: '2026-12-07T09:00', end: '2026-12-07T10:00', title: 'Gym', calendarId: 'cal1' },
    ])
  })
  it('clips to the range', () => {
    expect(busyEvents(mk(''), 'c', '2026-12-08', '2026-12-09')).toEqual([])
    expect(busyEvents(mk(''), 'c', '2026-12-01', '2026-12-06')).toEqual([])
  })
  it('includes an event spanning midnight into the range', () => {
    const e = mk('', '20261206T230000', '20261207T010000')
    expect(busyEvents(e, 'c', '2026-12-07', '2026-12-07')).toHaveLength(1)
  })
  it('expands DAILY', () => {
    const b = busyEvents(mk('RRULE:FREQ=DAILY'), 'c', '2026-12-08', '2026-12-10')
    expect(b.map((x) => x.start)).toEqual(['2026-12-08T09:00', '2026-12-09T09:00', '2026-12-10T09:00'])
  })
  it('expands DAILY with INTERVAL', () => {
    const b = busyEvents(mk('RRULE:FREQ=DAILY;INTERVAL=3'), 'c', '2026-12-07', '2026-12-16')
    expect(b.map((x) => x.start.slice(0, 10))).toEqual(['2026-12-07', '2026-12-10', '2026-12-13', '2026-12-16'])
  })
  it('expands WEEKLY on the start weekday', () => {
    const b = busyEvents(mk('RRULE:FREQ=WEEKLY'), 'c', '2026-12-07', '2026-12-28')
    expect(b.map((x) => x.start.slice(0, 10))).toEqual(['2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'])
  })
  it('expands WEEKLY with BYDAY', () => {
    const b = busyEvents(mk('RRULE:FREQ=WEEKLY;BYDAY=MO,WE,FR'), 'c', '2026-12-07', '2026-12-13')
    expect(b.map((x) => x.start.slice(0, 10))).toEqual(['2026-12-07', '2026-12-09', '2026-12-11'])
  })
  it('expands WEEKLY with INTERVAL=2 and BYDAY', () => {
    const b = busyEvents(mk('RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH'), 'c', '2026-12-07', '2027-01-03')
    expect(b.map((x) => x.start.slice(0, 10))).toEqual(['2026-12-07', '2026-12-10', '2026-12-21', '2026-12-24'])
  })
  it('does not emit BYDAY days before DTSTART in the first week', () => {
    // Start on Wednesday 2026-12-09; MO of that week is earlier.
    const e = mk('RRULE:FREQ=WEEKLY;BYDAY=MO,WE', '20261209T090000', '20261209T100000')
    const b = busyEvents(e, 'c', '2026-12-01', '2026-12-16')
    expect(b.map((x) => x.start.slice(0, 10))).toEqual(['2026-12-09', '2026-12-14', '2026-12-16'])
  })
  it('expands MONTHLY by month day and skips short months', () => {
    const e = mk('RRULE:FREQ=MONTHLY', '20261231T090000', '20261231T100000')
    const b = busyEvents(e, 'c', '2026-12-01', '2027-05-31')
    expect(b.map((x) => x.start.slice(0, 10))).toEqual(['2026-12-31', '2027-01-31', '2027-03-31', '2027-05-31'])
  })
  it('honours UNTIL', () => {
    const b = busyEvents(mk('RRULE:FREQ=DAILY;UNTIL=20261209T090000'), 'c', '2026-12-07', '2026-12-31')
    expect(b).toHaveLength(3)
    const d = busyEvents(mk('RRULE:FREQ=DAILY;UNTIL=20261209'), 'c', '2026-12-07', '2026-12-31')
    expect(d).toHaveLength(3)
  })
  it('honours COUNT even when the range starts later', () => {
    const b = busyEvents(mk('RRULE:FREQ=DAILY;COUNT=5'), 'c', '2026-12-10', '2026-12-31')
    expect(b.map((x) => x.start.slice(0, 10))).toEqual(['2026-12-10', '2026-12-11'])
  })
  it('honours EXDATE', () => {
    const b = busyEvents(mk('RRULE:FREQ=DAILY\nEXDATE:20261208T090000'), 'c', '2026-12-07', '2026-12-09')
    expect(b.map((x) => x.start.slice(0, 10))).toEqual(['2026-12-07', '2026-12-09'])
  })
  it('skips all-day and transparent events', () => {
    const allDay = parseIcs('BEGIN:VEVENT\nUID:a\nDTSTART;VALUE=DATE:20261207\nDTEND;VALUE=DATE:20261208\nSUMMARY:Holiday\nEND:VEVENT')
    expect(busyEvents(allDay, 'c', '2026-12-01', '2026-12-31')).toEqual([])
    expect(busyEvents(mk('TRANSP:TRANSPARENT'), 'c', '2026-12-01', '2026-12-31')).toEqual([])
  })
  it('keeps the same wall-clock time for recurring events', () => {
    const b = busyEvents(mk('RRULE:FREQ=DAILY'), 'c', '2026-03-05', '2026-03-20')
    for (const x of b) expect(x.start.slice(11)).toBe('09:00')
  })
  it('expands a very old daily event into a recent range', () => {
    const b = busyEvents(mk('RRULE:FREQ=DAILY', '19700101T090000', '19700101T100000'), 'c', '2026-12-01', '2026-12-03')
    expect(b).toHaveLength(3)
    expect(b[0].start).toBe('2026-12-01T09:00')
  })
  it('expands old weekly, monthly and yearly events into a recent range', () => {
    expect(busyEvents(mk('RRULE:FREQ=WEEKLY;INTERVAL=2', '20000103T090000', '20000103T100000'), 'c', '2026-12-01', '2026-12-31').length).toBeGreaterThan(0)
    expect(busyEvents(mk('RRULE:FREQ=MONTHLY', '19900115T090000', '19900115T100000'), 'c', '2026-12-01', '2026-12-31')).toHaveLength(1)
    expect(busyEvents(mk('RRULE:FREQ=YEARLY', '19901210T090000', '19901210T100000'), 'c', '2026-12-01', '2026-12-31')).toHaveLength(1)
  })
})

describe('fetchFeed error messages', () => {
  afterEach(() => vi.unstubAllGlobals())
  const stub = (status: number, body: string) =>
    vi.stubGlobal('fetch', vi.fn(async () => new Response(body, { status })))
  it('explains a non-calendar link on 422', async () => {
    stub(422, '{"error":"Not a calendar file."}')
    await expect(fetchFeed('webcal://example.com/x.ics')).rejects.toThrow(/copied the calendar feed link/)
  })
  it('explains an oversized file on 413', async () => {
    stub(413, '{"error":"Calendar file is too large."}')
    await expect(fetchFeed('https://example.com/x.ics')).rejects.toThrow(/too big/)
  })
  it('keeps the unreachable message on 502', async () => {
    stub(502, '{"error":"Calendar unreachable."}')
    await expect(fetchFeed('https://example.com/x.ics')).rejects.toThrow(/didn't respond/)
  })
})
