// Pure helpers for "pieces": one scheduled allocation, or a chunk opened on its own, described in
// plain terms the UI can show. No React, no clock reads: the caller passes `now`.
import type { Allocation, AppState, Chunk, ClockTime, ISODate, ISODateTime, PlannedBlock, Task } from '../../types'
import { clockToMin, dateOf, fmtClock, fmtDate, fmtMin, minToClock, timeOf } from '../../engine/time'

export interface Piece {
  /** Unique within one list. */
  key: string
  /** Day the piece is planned on. */
  date: ISODate
  kind: 'chunk' | 'homework'
  taskId?: string
  chunkId?: string
  courseId?: string
  /** Task title, or "Homework". */
  title: string
  chunkTitle?: string
  courseName?: string
  courseColor?: number
  /** Minutes planned for this piece. */
  minutes: number
  /** Only part of what is left on the chunk. */
  partial: boolean
  start?: ClockTime
  end?: ClockTime
  due?: ISODateTime
  late: boolean
  /** Minutes still open on the whole chunk (estimate minus logged, never negative). */
  chunkRemainingMin: number
  /** Minutes left in the whole task after this piece, never negative. */
  taskLeftMin: number
}

export const remainingOf = (c: Chunk): number => Math.max(0, c.estMin - c.loggedMin)

/** Open minutes across a task's unfinished chunks. */
export const taskRemainingMin = (t: Task): number => t.chunks.reduce((n, c) => (c.done ? n : n + remainingOf(c)), 0)

export function pieceEnd(start: ClockTime, minutes: number): ClockTime {
  return minToClock(Math.min(clockToMin(start) + minutes, 24 * 60 - 1))
}

function courseOf(state: AppState, courseId: string | undefined) {
  return courseId === undefined ? undefined : state.courses.find((c) => c.id === courseId)
}

/** Describe an allocation. Returns undefined when its task, chunk or course no longer exists. */
export function buildPiece(state: AppState, alloc: Allocation, date: ISODate, index = 0): Piece | undefined {
  const end = pieceEnd(alloc.start, alloc.minutes)
  if (alloc.kind === 'homework') {
    const course = courseOf(state, alloc.courseId)
    if (!course) return undefined
    return {
      key: `${date}|hw:${course.id}|${index}`,
      date,
      kind: 'homework',
      courseId: course.id,
      title: 'Homework',
      courseName: course.name,
      courseColor: course.color,
      minutes: alloc.minutes,
      partial: false,
      start: alloc.start,
      end,
      late: false,
      chunkRemainingMin: alloc.minutes,
      taskLeftMin: 0,
    }
  }
  const task = state.tasks.find((t) => t.id === alloc.taskId)
  const chunk = task?.chunks.find((c) => c.id === alloc.chunkId)
  if (!task || !chunk) return undefined
  const course = courseOf(state, task.courseId)
  return {
    key: `${date}|${chunk.id}|${index}`,
    date,
    kind: 'chunk',
    taskId: task.id,
    chunkId: chunk.id,
    courseId: course?.id,
    title: task.title,
    chunkTitle: chunk.title,
    courseName: course?.name,
    courseColor: course?.color,
    minutes: alloc.minutes,
    partial: alloc.partial,
    start: alloc.start,
    end,
    due: task.due,
    late: alloc.late === true,
    chunkRemainingMin: remainingOf(chunk),
    taskLeftMin: Math.max(0, taskRemainingMin(task) - alloc.minutes),
  }
}

/** A chunk opened on its own (the coach's "Start 15 minutes"). Undefined if it is gone or already done. */
export function pieceFromChunk(state: AppState, chunkId: string, minutes: number, date: ISODate): Piece | undefined {
  for (const task of state.tasks) {
    const chunk = task.chunks.find((c) => c.id === chunkId)
    if (!chunk) continue
    if (chunk.done) return undefined
    const course = courseOf(state, task.courseId)
    const left = remainingOf(chunk)
    const mins = Math.max(1, Math.round(left > 0 ? Math.min(minutes, left) : minutes))
    return {
      key: `focus|${chunk.id}`,
      date,
      kind: 'chunk',
      taskId: task.id,
      chunkId: chunk.id,
      courseId: course?.id,
      title: task.title,
      chunkTitle: chunk.title,
      courseName: course?.name,
      courseColor: course?.color,
      minutes: mins,
      partial: left > mins,
      due: task.due,
      late: false,
      chunkRemainingMin: left,
      taskLeftMin: Math.max(0, taskRemainingMin(task) - mins),
    }
  }
  return undefined
}

/** Today's allocations in clock order across blocks. */
export function flattenAllocations(blocks: PlannedBlock[]): Allocation[] {
  const all = blocks.flatMap((b) => b.allocations)
  return all
    .map((a, i) => ({ a, i }))
    .sort((x, y) => clockToMin(x.a.start) - clockToMin(y.a.start) || x.i - y.i)
    .map((x) => x.a)
}

/** Minutes planned for one task across the given blocks. */
export function plannedMinForTask(blocks: PlannedBlock[], taskId: string): number {
  let n = 0
  for (const b of blocks) for (const a of b.allocations) if (a.kind === 'chunk' && a.taskId === taskId) n += a.minutes
  return n
}

/** Today only: the piece's laid-out end time is already past. */
export function isBehindClock(piece: Piece, today: ISODate, now: ISODateTime): boolean {
  if (piece.date !== today || piece.end === undefined) return false
  return clockToMin(piece.end) <= clockToMin(timeOf(now))
}

export type CheckOff =
  | { type: 'completeChunk'; chunkId: string; date: ISODate }
  | { type: 'logChunkTime'; chunkId: string; minutes: number; date: ISODate }
  | { type: 'completeHomework'; courseId: string; date: ISODate; minutes: number }

/**
 * What ticking a piece does. Work on a chunk is always dated today (working ahead counts today).
 * Homework keeps its own date, because the engine keys the check-off by (course, date).
 */
export function planCheckOff(piece: Piece, today: ISODate): CheckOff | undefined {
  if (piece.kind === 'homework') {
    return piece.courseId === undefined ? undefined : { type: 'completeHomework', courseId: piece.courseId, date: piece.date, minutes: piece.minutes }
  }
  if (piece.chunkId === undefined) return undefined
  return piece.partial
    ? { type: 'logChunkTime', chunkId: piece.chunkId, minutes: piece.minutes, date: today }
    : { type: 'completeChunk', chunkId: piece.chunkId, date: today }
}

/** Homework check-offs for several pieces: one entry per class and day, minutes summed (a class can have two blocks in a day). */
export function planCheckOffAll(pieces: Piece[], today: ISODate): { courseId: string; date: ISODate; minutes: number }[] {
  const map = new Map<string, { courseId: string; date: ISODate; minutes: number }>()
  for (const piece of pieces) {
    const plan = planCheckOff(piece, today)
    if (plan?.type !== 'completeHomework') continue
    const key = `${plan.courseId}|${plan.date}`
    const prev = map.get(key)
    if (prev) prev.minutes += plan.minutes
    else map.set(key, { courseId: plan.courseId, date: plan.date, minutes: plan.minutes })
  }
  return [...map.values()]
}

/** "Done" with an entered number of minutes: finish the chunk, or only log if clearly less than what is left. */
export function shouldFinishChunk(piece: Piece, minutes: number): boolean {
  return !piece.partial || minutes >= piece.chunkRemainingMin
}

/** Short name for toasts and labels: "Econ essay, Outline" or "Calc homework". */
export function pieceName(piece: Piece): string {
  if (piece.kind === 'homework') return piece.courseName ? `${piece.courseName} homework` : 'Homework'
  return piece.chunkTitle && piece.chunkTitle !== piece.title ? `${piece.title}, ${piece.chunkTitle}` : piece.title
}

/** 'Dec 8' from an ISO date. */
export const fmtShortDate = (date: ISODate): string => fmtDate(date).split(' ').slice(1).join(' ')

export interface MetaParts {
  /** '7:00pm-7:30pm', when the piece has a clock time. */
  range?: string
  /** '30m' */
  length: string
  /** 'finish by Dec 8' (not late). */
  finishBy?: string
  /** 'was due Dec 8' (late; the row shows it after a LATE marker). */
  wasDue?: string
  /** '2h 50m left in task', only when the piece is part of a bigger chunk. */
  left?: string
}

/** The pieces of a row's meta line, in order: range, length, finish-by or was-due, minutes left in the task. */
export function pieceMeta(piece: Piece): MetaParts {
  const due = piece.due ? fmtShortDate(dateOf(piece.due)) : undefined
  return {
    range: piece.start && piece.end ? `${fmtClock(piece.start)}-${fmtClock(piece.end)}` : undefined,
    length: fmtMin(piece.minutes),
    finishBy: due && !piece.late ? `finish by ${due}` : undefined,
    wasDue: due && piece.late ? `was due ${due}` : undefined,
    left: piece.partial && piece.taskLeftMin > 0 ? `${fmtMin(piece.taskLeftMin)} left in task` : undefined,
  }
}

/** Row title: 'Task title: chunk title', just the task title when the chunk repeats it, 'Homework' for homework. */
export function pieceRowTitle(piece: Piece): string {
  if (piece.kind === 'homework') return 'Homework'
  return piece.chunkTitle && piece.chunkTitle !== piece.title ? `${piece.title}: ${piece.chunkTitle}` : piece.title
}
