// Which piece a saved focus timer belongs to, by ids (not by position in the day, which changes
// whenever the plan reshuffles). Pure.
import type { AppState, ISODate, PlannedBlock } from '../../types'
import { buildPiece, flattenAllocations, pieceFromChunk } from '../items/pieces'
import type { Piece } from '../items/pieces'
import { clearFocusSession, readFocusSession } from './focusSession'
import type { FocusSession, FocusTarget } from './focusSession'

export function targetOfPiece(piece: Piece): FocusTarget | undefined {
  if (piece.kind === 'homework') return piece.courseId !== undefined ? { kind: 'homework', courseId: piece.courseId, date: piece.date } : undefined
  return piece.chunkId !== undefined ? { kind: 'chunk', chunkId: piece.chunkId } : undefined
}

/** True when the session was started on this piece (same chunk, or same class and day). */
export function sessionMatchesPiece(s: FocusSession, piece: Piece): boolean {
  const t = s.target
  if (!t) return s.pieceKey === piece.key
  if (t.kind === 'chunk') return piece.kind === 'chunk' && piece.chunkId === t.chunkId
  return piece.kind === 'homework' && piece.courseId === t.courseId && piece.date === t.date
}

/** The piece now in the plan that the session belongs to, if any. */
export function resolveSessionPiece(
  state: AppState,
  schedule: { days: { date: ISODate; blocks: PlannedBlock[] }[] },
  s: FocusSession,
  today: ISODate,
): Piece | undefined {
  if (s.miniMin !== undefined || s.pieceKey.startsWith('focus|')) {
    const chunkId = s.target?.kind === 'chunk' ? s.target.chunkId : s.pieceKey.slice(6)
    return pieceFromChunk(state, chunkId, s.miniMin ?? 15, today)
  }
  for (const day of schedule.days) {
    for (const [i, a] of flattenAllocations(day.blocks).entries()) {
      const p = buildPiece(state, a, day.date, i)
      if (p && sessionMatchesPiece(s, p)) return p
    }
  }
  return undefined
}

/** End the saved focus timer if it was started on one of these chunks. Old sessions without a target use their key. */
export function endTimerForChunks(chunkIds: string[]): void {
  const s = readFocusSession()
  if (!s) return
  const t = s.target
  const hit = t ? t.kind === 'chunk' && chunkIds.includes(t.chunkId) : s.pieceKey.startsWith('focus|') && chunkIds.includes(s.pieceKey.slice(6))
  if (hit) clearFocusSession()
}

/** End the saved focus timer if it was started on this class's homework for this day. */
export function endTimerForHomework(courseId: string, date: string): void {
  const s = readFocusSession()
  if (!s) return
  const t = s.target
  if (t?.kind === 'homework' && t.courseId === courseId && t.date === date) clearFocusSession()
}

/** End the saved focus timer if it belongs to this piece (or, with chunkIds, to one of these chunks). */
export function endTimerForPiece(piece: Piece, chunkIds: string[] = []): void {
  const s = readFocusSession()
  if (s && sessionMatchesPiece(s, piece)) clearFocusSession()
  else endTimerForChunks(chunkIds)
}
