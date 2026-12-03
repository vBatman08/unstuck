// Hand-written iCalendar parser plus Canvas / busy-calendar helpers. Pure functions.
import type { AppState, BusyEvent, ImportCandidate, ISODate, ISODateTime, TaskKind } from '../types'
import { applyEarlyDueRule, defaultEstimate } from './bulk'
import { addDays, addMinutes, dateOf, daysBetween, fromDate, minutesBetween, timeOf } from './time'

export interface IcsEvent {
  uid: string
  summary: string
  description?: string
  url?: string
  start: ISODateTime
  end?: ISODateTime
  allDay: boolean
  rrule?: string
  exdates: ISODateTime[]
  transparent: boolean
}

// ---------------------------------------------------------------- parsing

interface Prop {
  name: string
  params: Record<string, string>
  value: string
}

function unfold(text: string): string[] {
  const out: string[] = []
  for (const raw of text.replace(/^﻿/, '').split(/\r\n|\n|\r/)) {
    if ((raw.startsWith(' ') || raw.startsWith('\t')) && out.length > 0) out[out.length - 1] += raw.slice(1)
    else out.push(raw)
  }
  return out
}

function parseLine(line: string): Prop | null {
  let inQuote = false
  let colon = -1
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') inQuote = !inQuote
    else if (c === ':' && !inQuote) {
      colon = i
      break
    }
  }
  if (colon <= 0) return null
  const head = line.slice(0, colon)
  const value = line.slice(colon + 1)
  const segs: string[] = []
  let cur = ''
  inQuote = false
  for (const c of head) {
    if (c === '"') inQuote = !inQuote
    if (c === ';' && !inQuote) {
      segs.push(cur)
      cur = ''
    } else cur += c
  }
  segs.push(cur)
  const name = segs[0].trim().toUpperCase()
  if (!name) return null
  const params: Record<string, string> = {}
  for (const s of segs.slice(1)) {
    const eq = s.indexOf('=')
    if (eq > 0) params[s.slice(0, eq).trim().toUpperCase()] = s.slice(eq + 1).replace(/^"|"$/g, '')
  }
  return { name, params, value }
}

function unescapeText(v: string): string {
  return v.replace(/\\([nN,;\\])/g, (_m, c: string) => (c === 'n' || c === 'N' ? '\n' : c))
}

const pad = (n: number) => String(n).padStart(2, '0')

interface RawDate {
  y: number
  mo: number
  d: number
  h: number
  mi: number
  utc: boolean
  dateOnly: boolean
}

function parseRawDate(v: string): RawDate | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?(Z)?$/i.exec(v.trim())
  if (!m) return null
  const y = +m[1]
  const mo = +m[2]
  const d = +m[3]
  const h = m[4] === undefined ? 0 : +m[4]
  const mi = m[5] === undefined ? 0 : +m[5]
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 24 || mi > 59) return null
  return { y, mo, d, h, mi, utc: !!m[7], dateOnly: m[4] === undefined }
}

const fmtParts = (y: number, mo: number, d: number, h: number, mi: number): ISODateTime =>
  `${String(y).padStart(4, '0')}-${pad(mo)}-${pad(d)}T${pad(h)}:${pad(mi)}`

const dtfCache = new Map<string, Intl.DateTimeFormat>()
function zoneFormatter(tz: string): Intl.DateTimeFormat {
  let f = dtfCache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
    dtfCache.set(tz, f)
  }
  return f
}

/** Offset of `tz` from UTC at instant `ts`, in ms. Throws RangeError for an unknown zone. */
function zoneOffset(ts: number, tz: string): number {
  const p: Record<string, number> = {}
  for (const part of zoneFormatter(tz).formatToParts(new Date(ts))) {
    if (part.type !== 'literal') p[part.type] = +part.value
  }
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second)
  return asUtc - Math.floor(ts / 1000) * 1000
}

/** Wall time in a named zone to the device's local wall time. Unknown zone: treated as floating. */
function zonedToLocal(r: RawDate, tz: string): ISODateTime {
  try {
    const wall = Date.UTC(r.y, r.mo - 1, r.d, r.h, r.mi)
    let ts = wall - zoneOffset(wall, tz)
    ts = wall - zoneOffset(ts, tz)
    return fromDate(new Date(ts))
  } catch {
    return fmtParts(r.y, r.mo, r.d, r.h, r.mi)
  }
}

function convertDate(v: string, params: Record<string, string>): { dt: ISODateTime; allDay: boolean } | null {
  const r = parseRawDate(v)
  if (!r) return null
  if (r.dateOnly || params['VALUE'] === 'DATE') return { dt: fmtParts(r.y, r.mo, r.d, 0, 0), allDay: true }
  if (r.utc) return { dt: fromDate(new Date(Date.UTC(r.y, r.mo - 1, r.d, r.h, r.mi))), allDay: false }
  const tz = params['TZID']
  if (tz) return { dt: zonedToLocal(r, tz), allDay: false }
  return { dt: fmtParts(r.y, r.mo, r.d, r.h, r.mi), allDay: false }
}

function parseDuration(v: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(v.trim())
  if (!m) return null
  const mins = +(m[2] ?? 0) * 10080 + +(m[3] ?? 0) * 1440 + +(m[4] ?? 0) * 60 + +(m[5] ?? 0)
  return m[1] === '-' ? -mins : mins
}

export function parseIcs(text: string): IcsEvent[] {
  const events: IcsEvent[] = []
  try {
    if (typeof text !== 'string') return events
    let props: Prop[] | null = null
    let depth = 0
    for (const line of unfold(text)) {
      const upper = line.length > 40 ? line.slice(0, 40).toUpperCase() : line.trimEnd().toUpperCase()
      if (upper === 'BEGIN:VEVENT') {
        props = []
        depth = 0
        continue
      }
      if (!props) continue
      if (upper.startsWith('BEGIN:')) {
        depth++
        continue
      }
      if (upper.startsWith('END:')) {
        if (depth > 0) {
          depth--
          continue
        }
        const ev = buildEvent(props, events.length)
        if (ev) events.push(ev)
        props = null
        continue
      }
      if (depth > 0) continue
      const p = parseLine(line)
      if (p) props.push(p)
    }
  } catch {
    // return what we have
  }
  return events
}

function buildEvent(props: Prop[], index: number): IcsEvent | null {
  try {
    const first = (n: string) => props.find((p) => p.name === n)
    const ds = first('DTSTART')
    if (!ds) return null
    const s = convertDate(ds.value, ds.params)
    if (!s) return null
    let end: ISODateTime | undefined
    const de = first('DTEND')
    if (de) end = convertDate(de.value, de.params)?.dt
    else {
      const du = first('DURATION')
      const mins = du ? parseDuration(du.value) : null
      if (mins !== null) end = addMinutes(s.dt, mins)
    }
    const exdates: ISODateTime[] = []
    for (const p of props.filter((q) => q.name === 'EXDATE')) {
      for (const v of p.value.split(',')) {
        const c = convertDate(v, p.params)
        if (c) exdates.push(c.dt)
      }
    }
    const summary = unescapeText(first('SUMMARY')?.value ?? '').trim()
    const desc = first('DESCRIPTION')
    const url = first('URL')
    const rr = first('RRULE')
    const uidRaw = first('UID')?.value.trim()
    const ev: IcsEvent = {
      uid: uidRaw || `no-uid-${index}-${summary}-${s.dt}`,
      summary,
      start: s.dt,
      allDay: s.allDay,
      exdates,
      transparent: (first('TRANSP')?.value ?? '').trim().toUpperCase() === 'TRANSPARENT',
    }
    if (desc) ev.description = unescapeText(desc.value)
    if (url?.value.trim()) ev.url = url.value.trim()
    if (end) ev.end = end
    if (rr?.value.trim()) ev.rrule = rr.value.trim()
    return ev
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- Canvas

const isCanvasUid = (uid: string) => uid.startsWith('event-assignment') || uid.startsWith('event-calendar-event')

export function guessKind(title: string): TaskKind {
  const t = title.toLowerCase()
  // Project words win over test words: "Final essay" is a project.
  if (/\b(essay|paper|project|presentation|portfolio)\b/.test(t) || /\blab report\b/.test(t)) return 'project'
  if (/\b(quiz|quizzes|test|exam|midterm|final)\b/.test(t)) return 'test'
  return 'homework'
}

function splitSummary(summary: string): { title: string; courseName?: string } {
  const m = /^(.*)\[([^[\]]+)\]\s*$/s.exec(summary)
  if (m && m[1].trim()) return { title: m[1].trim(), courseName: m[2].trim() }
  return { title: summary.trim() }
}

export function canvasCandidates(events: IcsEvent[], state: AppState, now: ISODateTime): ImportCandidate[] {
  const canvasFeed = events.some((e) => isCanvasUid(e.uid))
  const rule = state.settings.earlyDueRule
  const out: ImportCandidate[] = []
  for (const e of events) {
    if (canvasFeed && !e.uid.startsWith('event-assignment')) continue
    const raw = e.allDay ? `${dateOf(e.start)}T23:59` : e.start
    const due = rule.enabled ? applyEarlyDueRule(raw, rule) : raw
    const { title, courseName } = splitSummary(e.summary)
    const kind = guessKind(title)
    const existing = state.tasks.find((t) => t.source.uid === e.uid)
    const c: ImportCandidate = {
      uid: e.uid,
      title: title || '(untitled)',
      due,
      originalDue: raw,
      kind,
      estMin: defaultEstimate(kind),
      include: !state.ignoredUids.includes(e.uid) && raw >= now && due >= now,
    }
    if (courseName) c.courseName = courseName
    if (existing) c.existingTaskId = existing.id
    out.push(c)
  }
  return out.sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.title.localeCompare(b.title)))
}

// ---------------------------------------------------------------- busy time

const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']
const MAX_PERIODS = 20000

interface Rule {
  freq: string
  interval: number
  byday: number[]
  until?: ISODateTime
  count?: number
}

function parseRule(rrule: string): Rule | null {
  const kv: Record<string, string> = {}
  for (const part of rrule.split(';')) {
    const eq = part.indexOf('=')
    if (eq > 0) kv[part.slice(0, eq).trim().toUpperCase()] = part.slice(eq + 1).trim().toUpperCase()
  }
  const freq = kv['FREQ']
  if (!freq || !['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return null
  const interval = Math.max(1, parseInt(kv['INTERVAL'] ?? '1', 10) || 1)
  const byday: number[] = []
  for (const tok of (kv['BYDAY'] ?? '').split(',')) {
    const i = DAY_CODES.indexOf(tok.slice(-2))
    if (i >= 0 && !byday.includes(i)) byday.push(i)
  }
  const r: Rule = { freq, interval, byday }
  if (kv['UNTIL']) {
    const raw = parseRawDate(kv['UNTIL'])
    if (raw) {
      r.until = raw.dateOnly ? fmtParts(raw.y, raw.mo, raw.d, 23, 59) : convertDate(kv['UNTIL'], {})!.dt
    }
  }
  if (kv['COUNT']) {
    const n = parseInt(kv['COUNT'], 10)
    if (n > 0) r.count = n
  }
  return r
}

const weekdayIdx = (date: ISODate) => new Date(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)).getDay()

/** Dates (sorted) for the k-th period of the rule. */
function periodDates(rule: Rule, startDate: ISODate, k: number): ISODate[] {
  const y = +startDate.slice(0, 4)
  const mo = +startDate.slice(5, 7)
  const d = +startDate.slice(8, 10)
  switch (rule.freq) {
    case 'DAILY':
      return [addDays(startDate, k * rule.interval)]
    case 'WEEKLY': {
      const days = rule.byday.length ? rule.byday : [weekdayIdx(startDate)]
      const monday = addDays(startDate, -((weekdayIdx(startDate) + 6) % 7))
      const weekStart = addDays(monday, 7 * rule.interval * k)
      return days
        .map((w) => addDays(weekStart, (w + 6) % 7))
        .sort()
        .filter((x) => x >= startDate)
    }
    case 'MONTHLY': {
      const idx = mo - 1 + k * rule.interval
      const yy = y + Math.floor(idx / 12)
      const mm = (((idx % 12) + 12) % 12) + 1
      const dim = new Date(yy, mm, 0).getDate()
      return d <= dim ? [`${String(yy).padStart(4, '0')}-${pad(mm)}-${pad(d)}`] : []
    }
    default: {
      const yy = y + k * rule.interval
      const dim = new Date(yy, mo, 0).getDate()
      return d <= dim ? [`${String(yy).padStart(4, '0')}-${pad(mo)}-${pad(d)}`] : []
    }
  }
}

export function busyEvents(events: IcsEvent[], calendarId: string, from: ISODate, to: ISODate): BusyEvent[] {
  const rangeStart: ISODateTime = `${from}T00:00`
  const rangeEnd: ISODateTime = `${addDays(to, 1)}T00:00`
  const out: BusyEvent[] = []
  for (const ev of events) {
    try {
      if (ev.allDay || ev.transparent || !ev.end) continue
      const dur = minutesBetween(ev.start, ev.end)
      if (dur <= 0) continue
      const time = timeOf(ev.start)
      const startDate = dateOf(ev.start)
      const starts: ISODateTime[] = []
      const rule = ev.rrule ? parseRule(ev.rrule) : null
      if (!rule) {
        starts.push(ev.start)
      } else {
        let emitted = 0
        let kStart = 0
        if (rule.count === undefined) {
          const sy = +startDate.slice(0, 4)
          const sm = +startDate.slice(5, 7)
          const fy = +from.slice(0, 4)
          const fm = +from.slice(5, 7)
          const n = Math.max(1, rule.interval)
          if (rule.freq === 'DAILY') kStart = Math.floor(daysBetween(startDate, from) / n) - 1
          else if (rule.freq === 'WEEKLY') kStart = Math.floor(daysBetween(startDate, from) / (7 * n)) - 1
          else if (rule.freq === 'MONTHLY') kStart = Math.floor(((fy - sy) * 12 + fm - sm) / n) - 1
          else kStart = Math.floor((fy - sy) / n) - 1
          kStart = Math.max(0, kStart)
        }
        outer: for (let k = kStart; k < kStart + MAX_PERIODS; k++) {
          const dates = periodDates(rule, startDate, k)
          if (dates.length && dates[0] >= dateOf(rangeEnd)) break
          for (const date of dates) {
            const s = `${date}T${time}`
            if (rule.until && s > rule.until) break outer
            emitted++
            if (rule.count !== undefined && emitted > rule.count) break outer
            if (s >= rangeEnd) break outer
            starts.push(s)
          }
        }
      }
      for (const s of starts) {
        if (ev.exdates.includes(s)) continue
        const e = addMinutes(s, dur)
        if (s < rangeEnd && e > rangeStart) {
          const b: BusyEvent = { id: `${calendarId}:${ev.uid}:${s}`, start: s, end: e, calendarId }
          if (ev.summary) b.title = ev.summary
          out.push(b)
        }
      }
    } catch {
      // skip a broken event
    }
  }
  return out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0))
}
