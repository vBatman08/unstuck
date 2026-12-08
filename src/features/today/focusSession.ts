// The focus timer's saved session: work and break phases on the wall clock. Pure except for the
// storage helpers and the hook at the bottom. Break time is never counted as work.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { Reminder } from '../../types'
import { fmtTimer } from './logic'

export type FocusRhythm = '25-5' | '45-10' | 'none'

/** What the timer belongs to, by ids that survive the plan reshuffling. */
export type FocusTarget = { kind: 'chunk'; chunkId: string } | { kind: 'homework'; courseId: string; date: string }

export interface FocusSession {
  v: 1
  /** The piece's key when the timer started. Only a fallback for sessions saved without a target. */
  pieceKey: string
  target?: FocusTarget
  /** What the bar and notifications show. */
  title: string
  rhythm: FocusRhythm
  startedMs: number
  /** Total paused time so far, ms. */
  pausedMs: number
  /** Set while paused. */
  pausedAt?: number
  /** "Just N minutes": counts down, no breaks. */
  miniMin?: number
}

export interface Phase {
  phase: 'work' | 'break'
  leftSec: number
  workSec: number
  paused: boolean
}

export const FOCUS_KEY = 'unstuck:focus'
const MAX_WORK_SEC = 3 * 3600
const MAX_AGE_MS = 12 * 3600 * 1000
const CHANGE_EVENT = 'unstuck:focus-change'

const RHYTHMS: Record<Exclude<FocusRhythm, 'none'>, { workMin: number; breakMin: number }> = {
  '25-5': { workMin: 25, breakMin: 5 },
  '45-10': { workMin: 45, breakMin: 10 },
}

/** Break length in minutes (0 for no breaks). */
export const breakMinutes = (r: FocusRhythm): number => (r === 'none' ? 0 : RHYTHMS[r].breakMin)

export function startSession(
  pieceKey: string,
  title: string,
  rhythm: FocusRhythm,
  nowMs: number,
  miniMin?: number,
  target?: FocusTarget,
): FocusSession {
  const base: FocusSession = { v: 1, pieceKey, title, rhythm, startedMs: nowMs, pausedMs: 0 }
  if (target) base.target = target
  return miniMin !== undefined ? { ...base, miniMin } : base
}

/** Minutes to pre-fill from the timer. A timer far past the plan (a forgotten one) is not offered. */
export function prefillMinutes(timerMin: number, plannedMin: number): { minutes: number; clamped: boolean } {
  if (timerMin > Math.max(plannedMin * 2, plannedMin + 30)) return { minutes: plannedMin, clamped: true }
  return { minutes: timerMin, clamped: false }
}

export function pauseSession(s: FocusSession, nowMs: number): FocusSession {
  return s.pausedAt !== undefined ? s : { ...s, pausedAt: nowMs }
}

export function resumeSession(s: FocusSession, nowMs: number): FocusSession {
  if (s.pausedAt === undefined) return s
  const { pausedAt, ...rest } = s
  return { ...rest, pausedMs: s.pausedMs + Math.max(0, nowMs - pausedAt) }
}

/** Seconds of running time (paused time left out). */
function runningSec(s: FocusSession, nowMs: number): number {
  const end = s.pausedAt ?? nowMs
  return Math.max(0, Math.floor((end - s.startedMs - s.pausedMs) / 1000))
}

const hasBreaks = (s: FocusSession): boolean => s.rhythm !== 'none' && s.miniMin === undefined

export function phaseAt(s: FocusSession, nowMs: number): Phase {
  const run = runningSec(s, nowMs)
  const paused = s.pausedAt !== undefined
  if (s.miniMin !== undefined) {
    return { phase: 'work', leftSec: Math.max(0, s.miniMin * 60 - run), workSec: Math.min(run, MAX_WORK_SEC), paused }
  }
  if (s.rhythm === 'none') return { phase: 'work', leftSec: 0, workSec: Math.min(run, MAX_WORK_SEC), paused }
  const w = RHYTHMS[s.rhythm].workMin * 60
  const b = RHYTHMS[s.rhythm].breakMin * 60
  const cycle = w + b
  const pos = run % cycle
  const cycles = Math.floor(run / cycle)
  const workSec = Math.min(cycles * w + Math.min(pos, w), MAX_WORK_SEC)
  return pos < w
    ? { phase: 'work', leftSec: w - pos, workSec, paused }
    : { phase: 'break', leftSec: cycle - pos, workSec, paused }
}

export const phaseLine = (rhythm: FocusRhythm, phase: 'work' | 'break'): string =>
  phase === 'break' ? `Break. ${breakMinutes(rhythm)} minutes.` : 'Back to it.'

/** The one line for the bar and the popup. */
export function sessionLine(s: FocusSession, nowMs: number): string {
  const p = phaseAt(s, nowMs)
  if (p.paused) return `${s.title} · paused`
  if (s.miniMin !== undefined) return `${s.title} · ${fmtTimer(p.leftSec)} left`
  if (s.rhythm === 'none') return `${s.title} · ${fmtTimer(p.workSec)}`
  return p.phase === 'work' ? `${s.title} · ${fmtTimer(p.leftSec)} to break` : `${s.title} · break, ${fmtTimer(p.leftSec)} left`
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** Local 'YYYY-MM-DDTHH:mm', rounded up to the next whole minute. */
function localMinute(ms: number): string {
  const d = new Date(Math.ceil(ms / 60000) * 60000)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** The next phase changes of a running session, at most 6. */
export function focusReminders(s: FocusSession | null, nowMs: number): Reminder[] {
  if (!s || s.pausedAt !== undefined || !hasBreaks(s)) return []
  const w = RHYTHMS[s.rhythm as Exclude<FocusRhythm, 'none'>].workMin * 60
  const b = RHYTHMS[s.rhythm as Exclude<FocusRhythm, 'none'>].breakMin * 60
  const run = (nowMs - s.startedMs - s.pausedMs) / 1000
  const out: Reminder[] = []
  // Boundary i: i even = work ends (break starts), i odd = break ends. Boundary i is at
  // floor(i / 2) * (w + b) + (i even ? w : w + b) of running time.
  for (let i = 0; out.length < 6 && i < 1000; i++) {
    // Work time reaching the cap ends the timer's counting; stop reminding there.
    if (Math.floor(i / 2) * w + w >= MAX_WORK_SEC) break
    const t = Math.floor(i / 2) * (w + b) + (i % 2 === 0 ? w : w + b)
    if (t <= run) continue
    out.push({
      at: localMinute(nowMs + (t - run) * 1000),
      kind: 'focus',
      tag: `focus:${s.startedMs}:${i}`,
      title: i % 2 === 0 ? `Break. ${b / 60} minutes.` : 'Back to it.',
      body: s.title,
      url: '#/today',
    })
  }
  return out
}

// ---------- storage ----------

const tooOld = (s: FocusSession, nowMs: number): boolean => nowMs - s.startedMs > MAX_AGE_MS

function parseTarget(x: unknown): FocusTarget | undefined {
  if (typeof x !== 'object' || x === null) return undefined
  const t = x as Record<string, unknown>
  if (t.kind === 'chunk' && typeof t.chunkId === 'string' && t.chunkId) return { kind: 'chunk', chunkId: t.chunkId }
  if (t.kind === 'homework' && typeof t.courseId === 'string' && t.courseId && typeof t.date === 'string' && t.date) {
    return { kind: 'homework', courseId: t.courseId, date: t.date }
  }
  return undefined
}

/** Tolerant parse: anything odd is "no session". Older than 12 hours counts as gone. */
export function parseSession(raw: string | null, nowMs: number): FocusSession | null {
  const s = parseStored(raw)
  return s && !tooOld(s, nowMs) ? s : null
}

/** The parse without the age check, so a hook can keep one object while the text is unchanged. */
function parseStored(raw: string | null): FocusSession | null {
  if (!raw) return null
  try {
    const o: unknown = JSON.parse(raw)
    if (typeof o !== 'object' || o === null) return null
    const r = o as Record<string, unknown>
    const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
    if (r.v !== 1 || typeof r.pieceKey !== 'string' || !num(r.startedMs)) return null
    const rhythm: FocusRhythm = r.rhythm === '45-10' || r.rhythm === 'none' ? r.rhythm : '25-5'
    const s: FocusSession = {
      v: 1,
      pieceKey: r.pieceKey,
      title: typeof r.title === 'string' ? r.title : 'Focus',
      rhythm,
      startedMs: r.startedMs,
      pausedMs: num(r.pausedMs) && r.pausedMs > 0 ? r.pausedMs : 0,
    }
    const target = parseTarget(r.target)
    if (target) s.target = target
    if (num(r.pausedAt)) s.pausedAt = r.pausedAt
    if (num(r.miniMin) && r.miniMin > 0) s.miniMin = r.miniMin
    return s
  } catch {
    return null
  }
}

function raw(): string | null {
  try {
    return localStorage.getItem(FOCUS_KEY)
  } catch {
    return null
  }
}

export function readFocusSession(nowMs: number = Date.now()): FocusSession | null {
  return parseSession(raw(), nowMs)
}

function notify(): void {
  try {
    window.dispatchEvent(new Event(CHANGE_EVENT))
  } catch {
    // no window (tests)
  }
}

export function writeFocusSession(s: FocusSession): void {
  try {
    localStorage.setItem(FOCUS_KEY, JSON.stringify(s))
  } catch {
    // storage full or blocked: the timer just will not survive a reload
  }
  notify()
}

export function clearFocusSession(): void {
  try {
    localStorage.removeItem(FOCUS_KEY)
  } catch {
    // ignore
  }
  notify()
}

function subscribe(cb: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === FOCUS_KEY) cb()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(CHANGE_EVENT, cb)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(CHANGE_EVENT, cb)
  }
}

/** The saved session (null when none) and the current time; ticks once a second while it runs. */
export function useFocusSession(): { session: FocusSession | null; nowMs: number } {
  const text = useSyncExternalStore(subscribe, raw, () => null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const stored = useMemo(() => parseStored(text), [text])
  const session = stored && !tooOld(stored, nowMs) ? stored : null
  const running = session !== null && session.pausedAt === undefined
  useEffect(() => {
    setNowMs(Date.now())
    if (!running) return
    const id = window.setInterval(() => setNowMs(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [running, text])
  return { session, nowMs }
}
