// Pure grouping for lists of planned rows: two or more daily-homework pieces on one day become one
// "Homework" group at the place of the first one. Named tasks (chunks) are never grouped.
import type { Piece } from './pieces'

export interface HomeworkGroup {
  type: 'group'
  /** Stable while the day's homework changes, so an open group stays open as classes are checked off. */
  key: string
  pieces: Piece[]
  minutes: number
  /** Distinct classes among the pieces (one class can have two homework blocks in a day). */
  classes: number
}

export interface SinglePiece {
  type: 'piece'
  key: string
  piece: Piece
}

export type PieceEntry = SinglePiece | HomeworkGroup

export function groupHomework(pieces: Piece[]): PieceEntry[] {
  const hw = pieces.filter((p) => p.kind === 'homework')
  const classes = new Set(hw.map((p) => p.courseId ?? p.key)).size
  if (classes < 2) return pieces.map((piece) => ({ type: 'piece', key: piece.key, piece }))
  const group: HomeworkGroup = {
    type: 'group',
    key: `${hw[0].date}|hw-group`,
    pieces: hw,
    minutes: hw.reduce((n, p) => n + p.minutes, 0),
    classes,
  }
  const out: PieceEntry[] = []
  let placed = false
  for (const piece of pieces) {
    if (piece.kind !== 'homework') out.push({ type: 'piece', key: piece.key, piece })
    else if (!placed) {
      out.push(group)
      placed = true
    }
  }
  return out
}

/** Start of the first piece to end of the last, only when the pieces run back to back. */
export function groupRange(pieces: Piece[]): { start: string; end: string } | undefined {
  const first = pieces[0]
  const last = pieces[pieces.length - 1]
  if (!first?.start || !last?.end) return undefined
  for (let i = 1; i < pieces.length; i++) if (pieces[i - 1].end !== pieces[i].start) return undefined
  return { start: first.start, end: last.end }
}
