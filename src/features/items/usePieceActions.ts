// Everything a user can do to one piece, with a toast and Undo for each. Shared by the to-do list,
// the piece menu, the Next up card and the focus view.
import { useMemo } from 'react'
import type { AppState, ISODate } from '../../types'
import { dateOf, fmtMin } from '../../engine/time'
import { navigate } from '../../lib/router'
import { useNow, useStore } from '../../store'
import { useToast } from '../../ui'
import { homeworkMinutesToLog, pieceName, planCheckOff, planCheckOffAll, restoreHomework, shouldFinishChunk, takeBackChunkWork } from './pieces'
import type { Piece } from './pieces'
import { endTimerForPiece as endTimerFor } from '../today/sessionTarget'

const loggedOn = (state: AppState, chunkId: string, date: ISODate): number =>
  state.workLog.reduce((n, w) => (w.chunkId === chunkId && w.date === date ? n + w.minutes : n), 0)

export interface PieceActions {
  checkOff: (piece: Piece) => void
  /** Check off several homework pieces with one toast and one Undo. */
  checkOffAll: (pieces: Piece[]) => void
  /** Log minutes, more to do. Chunks only. */
  logMore: (piece: Piece, minutes: number) => void
  /** Log minutes and finish the chunk (or check off the homework). */
  logAndFinish: (piece: Piece, minutes: number) => void
  /** "Done" in focus view: finish if the minutes cover what is left, otherwise just log. */
  done: (piece: Piece, minutes: number) => void
  finishTask: (piece: Piece) => void
  needMore: (piece: Piece) => void
  notToday: (piece: Piece, plannedMin: number) => void
  nothingAssigned: (piece: Piece) => void
  openTask: (piece: Piece) => void
}

export function usePieceActions(): PieceActions {
  const act = useStore((s) => s.act)
  const toast = useToast()
  const now = useNow()
  const today = dateOf(now)

  return useMemo(() => {
    const undoable = (message: string, undo: () => void) => toast.show(message, { action: { label: 'Undo', onClick: undo } })
    const ahead = (piece: Piece) => (piece.date > today ? ' Counted as work done today.' : '')

    /** Undo for logged chunk time: take back what this action added (newest first), nothing another device added since. */
    const undoLog = (chunkId: string, before: AppState) => {
      const after = useStore.getState().state
      const chunkOf = (s: AppState) => s.tasks.flatMap((t) => t.chunks).find((c) => c.id === chunkId)
      const minutes = loggedOn(after, chunkId, today) - loggedOn(before, chunkId, today)
      const finished = chunkOf(before)?.done !== true && chunkOf(after)?.done === true
      return () => act.replaceAll(takeBackChunkWork(useStore.getState().state, { chunkId, date: today, minutes, finished }))
    }

    const finishHomework = (piece: Piece, minutes: number) => {
      if (piece.courseId === undefined) return
      const { courseId, date } = piece
      // Minutes already logged for this class and day count too; Undo puts the earlier entry back.
      const before = useStore.getState().state
      const total = homeworkMinutesToLog(before, courseId, date, minutes)
      act.completeHomework({ courseId, date, minutes: total })
      const after = useStore.getState().state
      undoable(`Checked off ${pieceName(piece)}${total > 0 ? `, ${fmtMin(total)} logged` : ''}.${ahead(piece)}`, () =>
        act.replaceAll(restoreHomework(useStore.getState().state, before, after, courseId, date)),
      )
    }

    const log = (piece: Piece, minutes: number, finish: boolean) => {
      const chunkId = piece.chunkId
      if (chunkId === undefined) return
      const before = useStore.getState().state
      if (finish) act.completeChunk({ chunkId, minutes, date: today })
      else act.logChunkTime({ chunkId, minutes, date: today })
      const text = finish
        ? `Finished ${pieceName(piece)}${minutes > 0 ? `, ${fmtMin(minutes)} logged` : ''}.`
        : `Logged ${fmtMin(minutes)} on ${pieceName(piece)}.`
      undoable(text + ahead(piece), undoLog(chunkId, before))
    }

    return {
      checkOff(piece) {
        const plan = planCheckOff(piece, today)
        if (!plan) return
        endTimerFor(piece)
        if (plan.type === 'completeHomework') return finishHomework(piece, plan.minutes)
        const chunkId = plan.chunkId
        const before = useStore.getState().state
        if (plan.type === 'completeChunk') {
          act.completeChunk({ chunkId, date: today })
          undoable(`Finished ${pieceName(piece)}.${ahead(piece)}`, undoLog(chunkId, before))
        } else {
          act.logChunkTime({ chunkId, minutes: plan.minutes, date: today })
          undoable(`Logged ${fmtMin(plan.minutes)} on ${pieceName(piece)}.${ahead(piece)}`, undoLog(chunkId, before))
        }
      },
      checkOffAll(pieces) {
        const done = planCheckOffAll(pieces, today)
        const before = useStore.getState().state
        let total = 0
        for (const d of done) {
          const minutes = homeworkMinutesToLog(before, d.courseId, d.date, d.minutes)
          act.completeHomework({ courseId: d.courseId, date: d.date, minutes })
          total += minutes
        }
        if (done.length === 0) return
        const after = useStore.getState().state
        pieces.forEach((p) => endTimerFor(p))
        undoable(
          `Checked off homework for ${done.length} ${done.length === 1 ? 'class' : 'classes'}${total > 0 ? `, ${fmtMin(total)} logged` : ''}.${ahead(pieces[0])}`,
          () => act.replaceAll(done.reduce((s, d) => restoreHomework(s, before, after, d.courseId, d.date), useStore.getState().state)),
        )
      },
      logMore: (piece, minutes) => {
        if (minutes <= 0) return
        endTimerFor(piece)
        log(piece, minutes, false)
      },
      logAndFinish(piece, minutes) {
        endTimerFor(piece)
        if (piece.kind === 'homework') finishHomework(piece, minutes)
        else log(piece, minutes, true)
      },
      done(piece, minutes) {
        endTimerFor(piece)
        if (piece.kind === 'homework') finishHomework(piece, minutes)
        else log(piece, minutes, shouldFinishChunk(piece, minutes))
      },
      finishTask(piece) {
        const task = useStore.getState().state.tasks.find((t) => t.id === piece.taskId)
        if (!task) return
        endTimerFor(piece, task.chunks.map((c) => c.id))
        const open = task.chunks.filter((c) => !c.done).map((c) => c.id)
        act.finishTask({ taskId: task.id, date: today })
        undoable(`Marked ${task.title} finished.`, () => open.forEach((chunkId) => act.uncompleteChunk({ chunkId })))
      },
      needMore(piece) {
        const { taskId, chunkId } = piece
        if (taskId === undefined || chunkId === undefined) return
        const task = useStore.getState().state.tasks.find((t) => t.id === taskId)
        const prev = task?.chunks.find((c) => c.id === chunkId)?.estMin
        act.needMoreTime({ chunkId, minutes: 15 })
        undoable(`Added 15m to ${pieceName(piece)}.`, () => {
          if (prev !== undefined) act.updateChunk({ taskId, chunkId, patch: { estMin: prev } })
        })
      },
      notToday(piece, plannedMin) {
        const taskId = piece.taskId
        if (taskId === undefined) return
        endTimerFor(piece, useStore.getState().state.tasks.find((t) => t.id === taskId)?.chunks.map((c) => c.id))
        const before = useStore.getState().state
        const prevStart = before.tasks.find((t) => t.id === taskId)?.startOn
        act.pushTask({ taskId, today, minutes: plannedMin })
        const added = useStore.getState().state.pushLog.filter((e) => !before.pushLog.includes(e))
        undoable(`Moved ${piece.title} to tomorrow. ${fmtMin(plannedMin)} counts as pushed.`, () => {
          const cur = useStore.getState().state
          act.replaceAll({
            ...cur,
            tasks: cur.tasks.map((t) => {
              if (t.id !== taskId) return t
              if (prevStart !== undefined) return { ...t, startOn: prevStart }
              const { startOn: _drop, ...rest } = t
              return rest
            }),
            pushLog: cur.pushLog.filter((e) => !added.includes(e)),
          })
        })
      },
      nothingAssigned(piece) {
        if (piece.courseId === undefined) return
        endTimerFor(piece)
        const { courseId, date } = piece
        const before = useStore.getState().state
        act.noHomework({ courseId, date })
        const after = useStore.getState().state
        undoable(`Marked ${pieceName(piece)} as nothing assigned.`, () =>
          act.replaceAll(restoreHomework(useStore.getState().state, before, after, courseId, date)),
        )
      },
      openTask(piece) {
        if (piece.taskId !== undefined) navigate(`/tasks?open=${encodeURIComponent(piece.taskId)}`)
      },
    }
  }, [act, toast, today])
}
